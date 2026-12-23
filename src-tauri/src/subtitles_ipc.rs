//! Desktop only. Keep the native account, API token, selected file identifiers and signed links
//! on this side of the command boundary. The UI can only redeem a current search result.
use crate::boot::Boot;
use cv_app::services::AppServices;
use cv_app::subtitles::{Account, Error, Flags};
use cv_domain::ItemId;
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::State;

#[derive(Deserialize, Type)]
pub struct SubtitleAccountDto {
    key: String,
    username: String,
    password: String,
}

#[derive(Serialize, Type)]
pub struct SubtitleTrackDto {
    language: String,
    external: bool,
    forced: bool,
    sdh: bool,
}

#[derive(Serialize, Type)]
pub struct SubtitleTargetDto {
    filename: String,
    title: String,
    season: Option<u32>,
    episode: Option<u32>,
    tracks: Vec<SubtitleTrackDto>,
}

#[derive(Serialize, Type)]
pub struct SubtitleResultDto {
    token: String,
    title: String,
    release: String,
    matched: bool,
    forced: bool,
    sdh: bool,
    downloads: u32,
    name: String,
    exists: bool,
}

#[derive(Serialize, Type)]
pub struct SubtitleSavedDto {
    name: String,
    indexed: bool,
}

fn item(id: &str) -> Result<ItemId, Error> {
    id.parse::<i64>()
        .ok()
        .filter(|n| *n > 0)
        .map(ItemId)
        .ok_or(Error::Unavailable)
}

async fn run<T: Send + 'static>(
    boot: &Boot,
    op: impl FnOnce(&AppServices) -> Result<T, Error> + Send + 'static,
) -> Result<T, String> {
    let services = boot
        .services()
        .cloned()
        .ok_or_else(|| Error::Unavailable.to_string())?;
    tokio::task::spawn_blocking(move || op(&services))
        .await
        .map_err(|_| Error::Unavailable.to_string())?
        .map_err(|error| error.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn subtitles_configured(boot: State<'_, Boot>) -> Result<bool, String> {
    run(&boot, |s| s.subtitles().configured()).await
}

#[tauri::command]
#[specta::specta]
pub async fn configure_subtitles(
    boot: State<'_, Boot>,
    account: Option<SubtitleAccountDto>,
) -> Result<(), String> {
    run(&boot, move |s| {
        s.subtitles().configure(account.map(|a| Account {
            key: a.key,
            username: a.username,
            password: a.password,
        }))
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn subtitle_target(
    boot: State<'_, Boot>,
    id: String,
) -> Result<SubtitleTargetDto, String> {
    run(&boot, move |s| {
        let target = s.subtitles().inspect(s.db(), item(&id)?)?;
        Ok(SubtitleTargetDto {
            title: target.title,
            filename: target.filename,
            season: target.number.map(|n| n.0),
            episode: target.number.map(|n| n.1),
            tracks: target
                .tracks
                .into_iter()
                .map(|t| SubtitleTrackDto {
                    language: t.language,
                    external: t.external,
                    forced: t.flags.forced,
                    sdh: t.flags.sdh,
                })
                .collect(),
        })
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn search_subtitles(
    boot: State<'_, Boot>,
    id: String,
    language: String,
    forced: bool,
    sdh: bool,
) -> Result<Vec<SubtitleResultDto>, String> {
    run(&boot, move |s| {
        let hits = s.subtitles().search(
            s.db(),
            s.settings(),
            item(&id)?,
            &language,
            Flags { forced, sdh },
        )?;
        Ok(hits
            .into_iter()
            .map(|hit| SubtitleResultDto {
                token: hit.token,
                title: hit.title,
                release: hit.release,
                matched: hit.matched,
                forced: hit.flags.forced,
                sdh: hit.flags.sdh,
                downloads: hit.downloads,
                name: hit.name,
                exists: hit.exists,
            })
            .collect())
    })
    .await
}

#[tauri::command]
#[specta::specta]
pub async fn download_subtitle(
    boot: State<'_, Boot>,
    id: String,
    token: String,
) -> Result<SubtitleSavedDto, String> {
    run(&boot, move |s| {
        let result = s
            .subtitles()
            .download(s.db(), s.changes(), item(&id)?, &token)?;
        Ok(SubtitleSavedDto {
            name: result.name,
            indexed: result.indexed,
        })
    })
    .await
}
