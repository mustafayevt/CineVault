//! Explicit desktop subtitle discovery. Only opaque, short-lived choices are sent to the UI.
mod provider;
mod target;
#[cfg(test)]
mod tests;

use crate::app_settings::SettingsService;
use crate::changes::{ChangeHub, ChangePart};
use crate::secrets::SecretStore;
use crate::title_guard::{self, WRITE_WAIT, Work};
use cv_db::Database;
use cv_domain::ItemId;
use provider::{Api, Provider, Session};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
pub use target::{Target, Track};

const ACCOUNT: &str = "opensubtitles.com.v2";
const TTL: Duration = Duration::from_secs(15 * 60);

#[derive(Clone, Copy, Debug, PartialEq, Eq, thiserror::Error)]
pub enum Error {
    #[error("unavailable")]
    Unavailable,
    #[error("unsupported")]
    Unsupported,
    #[error("keyring")]
    Keyring,
    #[error("credentials")]
    Credentials,
    #[error("quota")]
    Quota,
    #[error("provider")]
    Provider,
    #[error("invalid")]
    Invalid,
    #[error("conflict")]
    Conflict,
    #[error("write")]
    Write,
    #[error("stale")]
    Stale,
    #[error("busy")]
    Busy,
}

#[derive(Serialize, Deserialize)]
pub struct Account {
    pub key: String,
    pub username: String,
    pub password: String,
}

/// Each login attempt and bearer session holds its own log masks. Retiring the session or
/// rejecting a bad login must not leave every old password in the process-wide mask list.
struct Masks(Vec<String>);

impl Masks {
    fn new(values: &[&str]) -> Self {
        static NEXT: AtomicU64 = AtomicU64::new(0);
        let mut owners = Vec::with_capacity(values.len());
        for value in values {
            let owner = format!(
                "subtitle-credential-{}",
                NEXT.fetch_add(1, Ordering::Relaxed)
            );
            crate::redact::hold_secret(&owner, value);
            owners.push(owner);
        }
        Self(owners)
    }
}

impl Drop for Masks {
    fn drop(&mut self) {
        for owner in &self.0 {
            crate::redact::release_secret(owner);
        }
    }
}

impl Account {
    fn validate(&self) -> Result<Masks, Error> {
        for value in [&self.key, &self.username, &self.password] {
            if value.trim().is_empty() || value.len() > 320 || value.chars().any(char::is_control) {
                return Err(Error::Credentials);
            }
        }
        Ok(Masks::new(&[&self.key, &self.username, &self.password]))
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Flags {
    pub forced: bool,
    pub sdh: bool,
}

pub struct ResultRow {
    pub token: String,
    pub release: String,
    pub title: String,
    pub flags: Flags,
    pub downloads: u32,
    pub matched: bool,
    pub name: String,
    pub exists: bool,
}

pub struct Saved {
    pub name: String,
    pub indexed: bool,
}

struct Choice {
    token: String,
    file: u32,
    name: String,
}

struct Search {
    id: ItemId,
    target: Target,
    choices: Vec<Choice>,
    created: Instant,
}

#[derive(Default)]
struct Cache {
    session: Option<(Instant, Session)>,
    search: Option<Search>,
}

/// Single in-flight operation. Changing credentials clears the old session and every pending pick.
pub struct SubtitleService {
    secrets: Arc<SecretStore>,
    cache: Mutex<Cache>,
}

impl SubtitleService {
    pub(crate) fn new(secrets: Arc<SecretStore>) -> Self {
        Self {
            secrets,
            cache: Mutex::default(),
        }
    }

    pub fn configured(&self) -> Result<bool, Error> {
        self.secrets.contains(ACCOUNT).map_err(|_| Error::Keyring)
    }

    /// Verify a new account before changing the old one. All fields share one credential so an
    /// interrupted update cannot mix the old account with a new key.
    pub fn configure(&self, account: Option<Account>) -> Result<(), Error> {
        self.configure_with(account, &Api)
    }

    fn configure_with(&self, account: Option<Account>, api: &dyn Provider) -> Result<(), Error> {
        let mut cache = self.cache.try_lock().map_err(|_| Error::Busy)?;
        let session = if let Some(account) = account {
            let _masks = account.validate()?;
            let session = api.login(&account)?;
            let secret = serde_json::to_string(&account).map_err(|_| Error::Credentials)?;
            self.secrets
                .set(ACCOUNT, &secret)
                .map_err(|_| Error::Keyring)?;
            Some((Instant::now(), session))
        } else {
            self.secrets.delete(ACCOUNT).map_err(|_| Error::Keyring)?;
            None
        };
        *cache = Cache {
            session,
            search: None,
        };
        Ok(())
    }

    fn session<'a>(&self, cache: &'a mut Cache, api: &dyn Provider) -> Result<&'a Session, Error> {
        if cache
            .session
            .as_ref()
            .is_none_or(|(now, _)| now.elapsed() >= TTL)
        {
            let raw = self
                .secrets
                .get(ACCOUNT)
                .map_err(|_| Error::Keyring)?
                .ok_or(Error::Credentials)?;
            let account: Account =
                serde_json::from_str(raw.expose()).map_err(|_| Error::Credentials)?;
            let _masks = account.validate()?;
            cache.session = Some((Instant::now(), api.login(&account)?));
        }
        cache
            .session
            .as_ref()
            .map(|(_, s)| s)
            .ok_or(Error::Credentials)
    }

    pub fn inspect(&self, db: &Database, id: ItemId) -> Result<Target, Error> {
        if !self.configured()? {
            return Err(Error::Credentials);
        }
        Target::load(db, id)
    }

    pub fn search(
        &self,
        db: &Database,
        settings: &SettingsService,
        id: ItemId,
        language: &str,
        only: Flags,
    ) -> Result<Vec<ResultRow>, Error> {
        self.search_with(db, settings, id, language, only, &Api)
    }

    fn search_with(
        &self,
        db: &Database,
        settings: &SettingsService,
        id: ItemId,
        language: &str,
        only: Flags,
        api: &dyn Provider,
    ) -> Result<Vec<ResultRow>, Error> {
        if !(language.len() == 2 && language.bytes().all(|b| b.is_ascii_lowercase())
            || language == "pt-BR")
            || cv_media::external::normalize_language(language).is_none()
        {
            return Err(Error::Invalid);
        }
        let mut cache = self.cache.try_lock().map_err(|_| Error::Busy)?;
        cache.search = None;
        let target = Target::load(db, id)?;
        let style = target.style(settings);
        let session = self.session(&mut cache, api)?;
        let hits = api.search(session, &target, language, only.forced, only.sdh);
        if matches!(hits, Err(Error::Credentials)) {
            cache.session = None;
        }
        let mut choices = Vec::new();
        let mut results = Vec::new();
        for hit in hits? {
            let mut nonce = [0u8; 16];
            getrandom::fill(&mut nonce).map_err(|_| Error::Invalid)?;
            let token = format!("{:032x}", u128::from_le_bytes(nonce));
            let name = target.name(language, hit.flags, style)?;
            let exists = target.conflicts(&name)?;
            if !exists {
                choices.push(Choice {
                    token: token.clone(),
                    file: hit.file,
                    name: name.clone(),
                });
            }
            results.push(ResultRow {
                token,
                release: hit.release,
                title: hit.title,
                flags: hit.flags,
                downloads: hit.downloads,
                matched: hit.matched,
                name,
                exists,
            });
        }
        cache.search = Some(Search {
            id,
            target,
            choices,
            created: Instant::now(),
        });
        Ok(results)
    }

    pub fn download(
        &self,
        db: &Database,
        changes: &Arc<ChangeHub>,
        id: ItemId,
        token: &str,
    ) -> Result<Saved, Error> {
        self.download_with(db, changes, id, token, &Api)
    }

    fn download_with(
        &self,
        db: &Database,
        changes: &Arc<ChangeHub>,
        id: ItemId,
        token: &str,
        api: &dyn Provider,
    ) -> Result<Saved, Error> {
        let mut cache = self.cache.try_lock().map_err(|_| Error::Busy)?;
        let search = cache
            .search
            .as_ref()
            .filter(|s| s.id == id && s.created.elapsed() < TTL)
            .ok_or(Error::Stale)?;
        let choice = search
            .choices
            .iter()
            .find(|choice| choice.token == token)
            .ok_or(Error::Stale)?;
        let name = choice.name.clone();
        let target = search.target.clone();
        let file = choice.file;
        if Target::load(db, id)? != target {
            return Err(Error::Stale);
        }
        if target.conflicts(&name)? {
            return Err(Error::Conflict);
        }
        let bytes = api.download(self.session(&mut cache, api)?, file);
        if matches!(bytes, Err(Error::Credentials)) {
            cache.session = None;
        }
        let bytes = bytes?;
        validate_srt(&bytes)?;
        // Do not keep a library lock while waiting for the network.
        let guard =
            title_guard::hold_items(db, &[id], Work::Write, WRITE_WAIT).map_err(|_| Error::Busy)?;
        if Target::load(db, id)? != target {
            return Err(Error::Stale);
        }
        let indexed = target.save(db, id, &name, &bytes)?;
        cache.search = None;
        drop(guard);
        if indexed {
            changes.publish(&[id], &[ChangePart::Files]);
        }
        Ok(Saved { name, indexed })
    }
}

fn time_ms(stamp: &str) -> Option<u64> {
    let (h, rest) = stamp.trim().split_once(':')?;
    let (m, rest) = rest.split_once(':')?;
    let (s, f) = rest.split_once([',', '.'])?;
    if !(1..=3).contains(&h.len()) || m.len() != 2 || s.len() != 2 || f.len() != 3 {
        return None;
    }
    let minutes = m.parse::<u64>().ok()?;
    let seconds = s.parse::<u64>().ok()?;
    if minutes >= 60 || seconds >= 60 {
        return None;
    }
    Some(((h.parse::<u64>().ok()? * 60 + minutes) * 60 + seconds) * 1000 + f.parse::<u64>().ok()?)
}

/// Require timed text, not a provider error document or an archive with a misleading extension.
fn validate_srt(bytes: &[u8]) -> Result<(), Error> {
    if bytes.len() > 4 * 1024 * 1024 {
        return Err(Error::Invalid);
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| Error::Invalid)?
        .trim_start_matches('\u{feff}');
    if text
        .chars()
        .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(Error::Invalid);
    }
    let normalized = text.replace("\r\n", "\n");
    let mut count = 0;
    for block in normalized
        .split("\n\n")
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        let mut lines = block.lines();
        let mut timing = lines.next().ok_or(Error::Invalid)?;
        if timing.trim().parse::<u32>().is_ok() {
            timing = lines.next().ok_or(Error::Invalid)?;
        }
        let (from, to) = timing.split_once("-->").ok_or(Error::Invalid)?;
        let start = time_ms(from).ok_or(Error::Invalid)?;
        let end = time_ms(to).ok_or(Error::Invalid)?;
        if end <= start || !lines.any(|s| !s.trim().is_empty()) {
            return Err(Error::Invalid);
        }
        count += 1;
    }
    if count == 0 {
        return Err(Error::Invalid);
    }
    Ok(())
}
