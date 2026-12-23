//! The state the server builds once at start-up.
//!
//! The desktop app builds its command state objects lazily, from the window's setup hook. The
//! server has no window and one lifetime, so every state object is built here, beside the
//! services, and lives as long as the process. The command bodies themselves are the ones in
//! `cv-ipc`; nothing in this module decides what a command does.

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::{Duration, Instant};

use axum::response::sse::Event;
use cv_app::collections::CollectionService;
use cv_app::drives::DrivesService;
use cv_app::history::HistoryService;
use cv_app::services::AppServices;
use cv_ipc::artwork::ArtworkState;
use cv_ipc::curation::CurationState;
use cv_ipc::edit::EditState;
use cv_ipc::episode_order::EpisodeOrderState;
use cv_ipc::episode_scrape::EpisodeScrapeState;
use cv_ipc::history::HistoryState;
use cv_ipc::image::ImageContext;
use cv_ipc::library_ops::LibraryOpsState;
use cv_ipc::matching::MatchState;
use cv_ipc::nfo::NfoState;
use cv_ipc::organize::OrganizeState;
use cv_ipc::provider_stream::SearchState;
use cv_ipc::providers::ProvidersState;
use cv_ipc::scan::ScanState;
use cv_ipc::settings::SettingsState;
use cv_ipc::sources::LibraryState;
use cv_ipc::tools::ToolsState;
use cv_ipc::torrent_stream::TorrentState;
use cv_ipc::updates::UpdatesState;
use ipnet::IpNet;
use serde::Serialize;
use serde_json::json;
use tokio::sync::mpsc;

type SseSender = mpsc::Sender<Result<Event, std::convert::Infallible>>;

/// How many messages a client keeps for a reconnect.
const STREAM_HISTORY: usize = 512;

struct ClientStream {
    sender: SseSender,
    disconnected_since: Option<Instant>,
    history: VecDeque<(u64, String)>,
    /// The key of the session that opened it; signing out ends the streams of that session.
    session: String,
}

impl ClientStream {
    /// Keep replay state briefly after a connection drops. A reload gets a new client id, so
    /// abandoning a page must not leave its entire history in the server for the session's life.
    fn expired(&mut self) -> bool {
        self.sender.is_closed()
            && self
                .disconnected_since
                .get_or_insert_with(Instant::now)
                .elapsed()
                >= Duration::from_secs(30)
    }
}

/// One Server-Sent Events connection per page, by the client id the page minted.
///
/// Every message carries a monotonic id, and each client keeps the last [`STREAM_HISTORY`] ones.
/// A reconnect sends `Last-Event-ID`; the buffered messages after it are replayed. When the gap is
/// larger than the buffer, a `reset` tells the page to reload its state instead of guessing.
#[derive(Default)]
pub(crate) struct Streams {
    clients: StdMutex<HashMap<String, ClientStream>>,
    next_id: AtomicU64,
}

impl Streams {
    /// Opens (or reopens) a client's stream and returns the messages it missed.
    pub(crate) fn connect(
        &self,
        client: &str,
        session: &str,
        last_event_id: Option<u64>,
    ) -> (
        Vec<Event>,
        mpsc::Receiver<Result<Event, std::convert::Infallible>>,
    ) {
        let (sender, receiver) = mpsc::channel(256);
        let Ok(mut clients) = self.clients.lock() else {
            return (Vec::new(), receiver);
        };
        clients.retain(|_, stream| !stream.expired());
        let entry = clients
            .entry(client.to_owned())
            .or_insert_with(|| ClientStream {
                sender: sender.clone(),
                disconnected_since: None,
                history: VecDeque::new(),
                session: session.to_owned(),
            });
        entry.sender = sender;
        entry.disconnected_since = None;
        if entry.session != session {
            entry.history.clear();
            entry.session = session.to_owned();
        }
        let mut replay = Vec::new();
        let mut reset = false;
        if let Some(last) = last_event_id {
            let oldest = entry.history.front().map(|(id, _)| *id);
            if oldest.is_none_or(|id| id > last.saturating_add(1)) {
                reset = true;
            } else {
                for (id, data) in &entry.history {
                    if *id > last {
                        replay.push(Event::default().id(id.to_string()).data(data.clone()));
                    }
                }
            }
        }
        if reset {
            replay.clear();
            replay.push(Event::default().data(json!({ "kind": "reset" }).to_string()));
        }
        (replay, receiver)
    }

    /// Ends every stream opened by the session (sign-out, password change, expiry).
    pub(crate) fn close_session(&self, session: &str) {
        if let Ok(mut clients) = self.clients.lock() {
            clients.retain(|_, stream| stream.session != session);
        }
    }

    /// Ends every stream except the one belonging to `session` (a password change keeps the
    /// browser that made it signed in).
    pub(crate) fn close_all_except(&self, session: &str) {
        if let Ok(mut clients) = self.clients.lock() {
            clients.retain(|_, stream| stream.session == session);
        }
    }

    /// Ends every stream (shutdown).
    pub(crate) fn close_all(&self) {
        if let Ok(mut clients) = self.clients.lock() {
            clients.clear();
        }
    }

    fn send_data(&self, client: &str, data: String) -> bool {
        let Ok(mut clients) = self.clients.lock() else {
            return false;
        };
        let Some(stream) = clients.get_mut(client) else {
            return false;
        };
        if stream.expired() {
            clients.remove(client);
            return false;
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        if stream.history.len() == STREAM_HISTORY {
            stream.history.pop_front();
        }
        stream.history.push_back((id, data.clone()));
        // A briefly disconnected page still needs its subscriptions. Buffer the message for
        // Last-Event-ID replay rather than telling the jobs and notices hubs to drop the sink.
        match stream
            .sender
            .try_send(Ok(Event::default().id(id.to_string()).data(data)))
        {
            Ok(()) | Err(mpsc::error::TrySendError::Closed(_)) => true,
            Err(mpsc::error::TrySendError::Full(_)) => false,
        }
    }

    /// One channel message: the shape `ui/src/lib/ipc.ts` reads as `{kind, stream, index, message}`.
    pub(crate) fn channel<T: Serialize>(
        &self,
        client: &str,
        stream: u64,
        index: &AtomicU64,
        message: &T,
    ) -> bool {
        let index = index.fetch_add(1, Ordering::Relaxed);
        let data = json!({
            "kind": "channel",
            "stream": stream,
            "index": index,
            "message": message,
        });
        self.send_data(client, data.to_string())
    }

    /// A typed event, as the UI's `events` map names it, to every open page.
    pub(crate) fn broadcast_event<T: Serialize>(&self, name: &str, payload: &T) {
        let data = json!({ "kind": "event", "event": name, "payload": payload }).to_string();
        let clients: Vec<String> = match self.clients.lock() {
            Ok(clients) => clients.keys().cloned().collect(),
            Err(_) => return,
        };
        for client in clients {
            self.send_data(&client, data.clone());
        }
    }
}

pub(crate) struct Commands {
    pub(crate) library: LibraryState,
    pub(crate) settings: SettingsState,
    pub(crate) scan: ScanState,
    pub(crate) matching: MatchState,
    pub(crate) artwork: ArtworkState,
    pub(crate) edit: EditState,
    pub(crate) organize: OrganizeState,
    pub(crate) nfo: NfoState,
    pub(crate) library_ops: LibraryOpsState,
    pub(crate) history: HistoryState,
    pub(crate) curation: CurationState,
    pub(crate) providers: ProvidersState,
    pub(crate) episode_order: EpisodeOrderState,
    pub(crate) episode_scrape: EpisodeScrapeState,
    pub(crate) torrent: TorrentState,
    pub(crate) tools: ToolsState,
    pub(crate) updates: UpdatesState,
    pub(crate) search: SearchState,
    /// The batch runner the selection actions queue their plans on.
    pub(crate) actions: Arc<cv_app::automation::CommandBackend>,
    pub(crate) drives: Option<Arc<DrivesService>>,
    pub(crate) collections: Option<Arc<CollectionService>>,
    /// The History reads. The undo commands go through the `history` state object beside it,
    /// which also knows the organize service and the deleted-files destination.
    pub(crate) history_reads: Arc<HistoryService>,
}

/// The state objects a host already has and the server must share rather than copy: the
/// desktop app's batch runner, drives service and move slot. The headless server passes the
/// default (it owns everything).
#[derive(Default)]
pub struct Borrowed {
    /// The batch runner of the selection actions.
    pub actions: Option<Arc<cv_app::automation::CommandBackend>>,
    /// The drives service, whose change callback refreshes the host's own Drives page.
    pub drives: Option<Arc<DrivesService>>,
    /// The library-ops state built with `LibraryOpsState::sharing_moves_with`.
    pub library_ops: Option<LibraryOpsState>,
}

impl Commands {
    /// Every state object the commands need, over `services`. Must run inside the tokio runtime:
    /// the batch runner the selection actions use is a task.
    pub(crate) fn build(
        services: &Arc<AppServices>,
        images: &ImageContext,
        borrowed: Borrowed,
    ) -> Self {
        let settings = SettingsState::from_services(Some(services));
        let tools = ToolsState::from_services(Some(services), &settings);
        let updates = UpdatesState::new(&settings);
        let library = LibraryState::from_services(services);
        let nfo = NfoState::new();
        let collections = nfo
            .service(&library)
            .ok()
            .map(|nfo| Arc::new(CollectionService::new(Arc::clone(services.db()), nfo)));
        let actions = borrowed.actions.unwrap_or_else(|| {
            let observer: Arc<dyn cv_db::repo::rename_journal::PathObserver> =
                Arc::clone(images.sources()) as _;
            let engine = cv_app::automation::BatchEngine::new(
                Arc::clone(services),
                cv_app::automation::EngineOptions {
                    path_observer: Some(observer),
                    ..cv_app::automation::EngineOptions::default()
                },
            );
            cv_app::automation::CommandBackend::start(engine)
        });
        let drives = borrowed.drives.unwrap_or_else(|| {
            let drives = DrivesService::new(Arc::clone(services.db()), Arc::clone(services.scan()));
            let choice: Arc<dyn cv_app::deleted_files::DeletedFilesSource> =
                Arc::clone(services.settings()) as _;
            drives.set_trash(
                cv_app::library_ops::PolicyBin::os(Arc::clone(&choice)),
                choice,
            );
            drives
        });
        let library_ops = borrowed
            .library_ops
            .unwrap_or_else(|| LibraryOpsState::new(Arc::clone(images.sources())));
        Self {
            settings,
            tools,
            updates,
            scan: ScanState::from_services(Some(services)),
            matching: MatchState::from_services(Some(services)),
            episode_order: EpisodeOrderState::from_services(Some(services)),
            episode_scrape: EpisodeScrapeState::from_services(Some(services)),
            artwork: ArtworkState::from_services(Some(services)),
            providers: ProvidersState::from_services(Some(services)),
            curation: CurationState::default(),
            organize: OrganizeState::new(Arc::clone(images.sources())),
            library_ops,
            history: HistoryState::new(Arc::clone(images.sources())),
            history_reads: Arc::new(HistoryService::new(Arc::clone(services.db()))),
            search: SearchState::from_services(Some(services)),
            actions,
            torrent: TorrentState::from_services(Some(services)),
            edit: EditState::new(),
            nfo,
            library,
            drives: Some(drives),
            collections,
        }
    }
}

/// One-time intents for permanent delete. A browser must mint one with the current password and
/// spend it within a minute on the exact same titles; the desktop asks Yes or No in its dialog.
#[derive(Default)]
pub(crate) struct DeleteGuard {
    intents: StdMutex<HashMap<String, DeleteIntent>>,
}

struct DeleteIntent {
    ids: BTreeSet<i64>,
    expires: Instant,
}

impl DeleteGuard {
    /// Whether Settings › Server allows permanent delete from a browser. Off by default.
    pub(crate) fn enabled(services: &AppServices) -> bool {
        services
            .settings()
            .values()
            .get("server.permanent-delete")
            .and_then(|value| value.as_bool())
            .unwrap_or(false)
    }

    /// Binds the exact item ids to a random token for 60 seconds.
    pub(crate) fn mint(&self, ids: &[String]) -> Option<String> {
        let ids = ids_of(ids)?;
        let token = random_token();
        let mut intents = self.lock();
        intents.retain(|_, intent| intent.expires > Instant::now());
        intents.insert(
            token.clone(),
            DeleteIntent {
                ids,
                expires: Instant::now() + Duration::from_secs(60),
            },
        );
        Some(token)
    }

    /// Spends an intent; false when it is unknown, expired or about another set of titles.
    pub(crate) fn consume(&self, token: &str, ids: &[String]) -> bool {
        let Some(ids) = ids_of(ids) else {
            return false;
        };
        let mut intents = self.lock();
        let Some(intent) = intents.remove(token) else {
            return false;
        };
        intent.expires > Instant::now() && intent.ids == ids
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, DeleteIntent>> {
        self.intents
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

fn ids_of(ids: &[String]) -> Option<BTreeSet<i64>> {
    ids.iter().map(|id| id.trim().parse::<i64>().ok()).collect()
}

pub(crate) fn random_token() -> String {
    use rand_core::{OsRng, RngCore};
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// One file of the interface: its bytes and its content type.
pub struct UiFile {
    pub bytes: Vec<u8>,
    pub mime: String,
}

/// Looks up a file of the interface by its path inside the build (`index.html`,
/// `assets/index-1a2b.js`).
pub type UiResolver = Arc<dyn Fn(&str) -> Option<UiFile> + Send + Sync>;

/// Where the interface's files come from: a folder (the headless server's `--ui`) or the files
/// built into the desktop app.
#[derive(Clone)]
pub enum UiAssets {
    Folder(std::path::PathBuf),
    Embedded(UiResolver),
}

/// Everything a handler needs. Cheap to clone: every field is shared.
#[derive(Clone)]
pub(crate) struct WebState {
    pub(crate) services: Arc<AppServices>,
    pub(crate) images: Arc<ImageContext>,
    pub(crate) auth: Arc<crate::auth::Auth>,
    pub(crate) progress: Arc<cv_ipc::jobs::ProgressHub>,
    pub(crate) notices: Arc<cv_ipc::notices::NoticeHub>,
    pub(crate) streams: Arc<Streams>,
    pub(crate) commands: Arc<Commands>,
    pub(crate) delete_guard: Arc<DeleteGuard>,
    pub(crate) data_root: std::path::PathBuf,
    pub(crate) bind: String,
    pub(crate) port: u16,
    pub(crate) keys_locked: bool,
    pub(crate) trust_proxy: Vec<IpNet>,
    pub(crate) ui: UiAssets,
    /// Refuse every peer outside the home network (the desktop's default).
    pub(crate) lan_only: bool,
    /// Set once a request came through a proxy that is not trusted, so the warning is logged
    /// once a run.
    pub(crate) proxy_warned: Arc<AtomicBool>,
}

#[cfg(test)]
mod stream_tests {
    use super::*;

    #[test]
    fn reconnect_replays_only_that_pages_messages_and_expires_closed_tabs() {
        let streams = Streams::default();
        let (_, first) = streams.connect("first", "session", None);
        let (_, mut second) = streams.connect("second", "session", None);
        assert!(streams.send_data("first", "one".to_owned()));
        drop(first);
        assert!(streams.send_data("first", "two".to_owned()));
        assert!(second.try_recv().is_err());
        let (replayed, first) = streams.connect("first", "session", Some(1));
        assert_eq!(replayed.len(), 1);
        drop(first);
        streams
            .clients
            .lock()
            .unwrap()
            .get_mut("first")
            .unwrap()
            .disconnected_since = Some(Instant::now() - Duration::from_secs(31));
        assert!(!streams.send_data("first", "expired".to_owned()));
        assert!(!streams.clients.lock().unwrap().contains_key("first"));
        assert!(streams.send_data("second", "still open".to_owned()));
        assert!(second.try_recv().is_ok());
    }
}
