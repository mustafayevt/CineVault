//! Resolve and recheck the library video. No renderer paths or provider filenames enter a write.
use std::fs;
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use cv_db::{Database, repo};
use cv_domain::{
    ItemDetail, ItemId, MediaFile, MediaFileType, SourceKind, StreamFlag, SubtitleStream,
};
use cv_media::external::{normalize_language, subtitle_file_stream};
use cv_rename::{SubtitleLanguageStyle, lang::language_tag};

use super::{Error, Flags};
use crate::app_settings::SettingsService;
use crate::rename_settings::{SUBTITLE_LANGUAGE_STYLE_KEY, active_profile_from_values};

#[derive(Debug, PartialEq, Eq, Clone)]
pub struct Track {
    pub language: String,
    pub external: bool,
    pub flags: Flags,
}

impl Track {
    fn from(stream: &SubtitleStream, external: bool) -> Self {
        Self {
            language: normalize_language(&stream.language).unwrap_or_default(),
            external,
            flags: Flags {
                sdh: stream.flags.contains(&StreamFlag::HearingImpaired),
                forced: stream.flags.contains(&StreamFlag::Forced),
            },
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub filename: String,
    pub title: String,
    pub number: Option<(u32, u32)>,
    pub tracks: Vec<Track>,
    pub(super) tmdb: Option<u64>,
    pub(super) imdb: Option<u64>,
    pub(super) year: u16,
    pub(super) path: PathBuf,
    pub(super) directory: String,
    pub(super) modified: SystemTime,
    pub(super) length: u64,
}

impl Target {
    pub(super) fn load(db: &Database, id: ItemId) -> Result<Self, Error> {
        let (item, parent, sources) = db
            .read(|c| {
                let item = repo::get_item(c, id)?.ok_or(cv_db::DbError::ItemNotFound(id.0))?;
                let parent = match (&item.detail, item.parent_id) {
                    (ItemDetail::Episode(_), Some(show)) => repo::get_item(c, show)?,
                    _ => None,
                };
                Ok((item, parent, repo::data_sources::list_sources(c, None)?))
            })
            .map_err(|_| Error::Unavailable)?;
        let (kind, number, feature) = match &item.detail {
            ItemDetail::Movie(m) if !m.is_disc && !m.stacked => (SourceKind::Movie, None, &item),
            ItemDetail::Episode(e) if !e.multi_episode && !e.stacked && !e.is_disc => {
                let n = e
                    .numbers
                    .get(&cv_domain::EpisodeGroup::aired())
                    .ok_or(Error::Unsupported)?;
                let parent = parent
                    .as_ref()
                    .filter(|p| matches!(p.detail, ItemDetail::Show(_)))
                    .ok_or(Error::Unsupported)?;
                (SourceKind::Tv, Some((n.season, n.episode)), parent)
            }
            _ => return Err(Error::Unsupported),
        };
        let mut videos = item
            .core
            .media_files
            .iter()
            .filter(|file| file.kind == MediaFileType::Video);
        let file = videos.next().ok_or(Error::Unavailable)?;
        if videos.next().is_some() || file.is_iso || file.filename.contains(['/', '\\', ':']) {
            return Err(Error::Unsupported);
        }
        let source = sources
            .iter()
            .find(|s| s.kind == kind && s.path == feature.core.data_source)
            .ok_or(Error::Unavailable)?;
        let root = Path::new(&source.path);
        let video = file.path();
        if !root.is_absolute()
            || !video.starts_with(root)
            || video
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err(Error::Unavailable);
        }
        let meta = video.symlink_metadata().map_err(|_| Error::Unavailable)?;
        let path = video.canonicalize().map_err(|_| Error::Unavailable)?;
        if !meta.is_file()
            || !path.starts_with(root.canonicalize().map_err(|_| Error::Unavailable)?)
        {
            return Err(Error::Unavailable);
        }
        let stem = video
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or(Error::Unavailable)?;
        let mut tracks: Vec<_> = file
            .subtitles
            .iter()
            .map(|s| Track::from(s, false))
            .collect();
        tracks.extend(
            item.core
                .media_files
                .iter()
                .filter(|f| f.kind == MediaFileType::Subtitle)
                .map(|f| Track::from(&subtitle_file_stream(f, stem), true)),
        );
        Ok(Self {
            filename: file.filename.clone(),
            title: feature.core.title.clone(),
            year: feature.core.year,
            imdb: feature
                .core
                .ids
                .get("imdb")
                .and_then(|id| id.trim_start_matches("tt").parse().ok()),
            tmdb: feature.core.ids.get_u64("tmdb"),
            path,
            directory: file.directory.clone(),
            modified: meta.modified().map_err(|_| Error::Unavailable)?,
            length: meta.len(),
            number,
            tracks,
        })
    }

    /// OpenSubtitles' video identifier uses only the first and last 64 KiB and the file size.
    pub(super) fn fingerprint(&self) -> Option<String> {
        if self.length < 131_072 {
            return None;
        }
        let mut video = fs::File::open(&self.path).ok()?;
        let mut bytes = vec![0u8; 65536];
        let mut value = self.length;
        for offset in [0, self.length - 65536] {
            video.seek(SeekFrom::Start(offset)).ok()?;
            video.read_exact(&mut bytes).ok()?;
            for chunk in bytes.as_chunks::<8>().0 {
                value = value.wrapping_add(u64::from_le_bytes(*chunk));
            }
        }
        Some(format!("{value:016x}"))
    }

    pub(super) fn style(&self, settings: &SettingsService) -> SubtitleLanguageStyle {
        let values = settings.values();
        if let Some(style) = values
            .get(SUBTITLE_LANGUAGE_STYLE_KEY)
            .and_then(|v| v.as_str())
            .and_then(SubtitleLanguageStyle::parse)
        {
            return style;
        }
        let profile = active_profile_from_values(&values);
        if self.number.is_some() {
            profile.tv.subtitle_language_style
        } else {
            profile.movie.subtitle_language_style
        }
    }

    pub(super) fn name(
        &self,
        language: &str,
        flags: Flags,
        style: SubtitleLanguageStyle,
    ) -> Result<String, Error> {
        let stem = Path::new(&self.filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .ok_or(Error::Unavailable)?;
        let tag = language_tag(language, style);
        if tag.is_empty() || tag.contains(['/', '\\', ':', '.']) {
            return Err(Error::Invalid);
        }
        let forced = if flags.forced { ".forced" } else { "" };
        let sdh = if flags.sdh { ".sdh" } else { "" };
        Ok(format!("{stem}.{tag}{forced}{sdh}.srt"))
    }

    pub(super) fn conflicts(&self, name: &str) -> Result<bool, Error> {
        // Include dangling symlinks so an unusable name does not spend a download.
        match self.path.with_file_name(name).symlink_metadata() {
            Ok(_) => Ok(true),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(false),
            Err(_) => Err(Error::Write),
        }
    }

    /// A conflict is checked before spending quota and again atomically by persist_noclobber.
    /// Never fall back to the check-then-replace path of persist_new on filesystems without links.
    pub(super) fn save(
        &self,
        db: &Database,
        id: ItemId,
        name: &str,
        bytes: &[u8],
    ) -> Result<bool, Error> {
        let directory = self.path.parent().ok_or(Error::Unavailable)?;
        let mut builder = tempfile::Builder::new();
        builder.prefix(".cinevault-").suffix(".cvpart");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(fs::Permissions::from_mode(0o666));
        }
        let mut tmp = builder.tempfile_in(directory).map_err(|_| Error::Write)?;
        tmp.write_all(bytes).map_err(|_| Error::Write)?;
        tmp.as_file().sync_all().map_err(|_| Error::Write)?;
        let published = tmp.persist_noclobber(directory.join(name)).map_err(|e| {
            if e.error.kind() == io::ErrorKind::AlreadyExists {
                Error::Conflict
            } else {
                Error::Write
            }
        })?;
        let mut subtitle = MediaFile::new(MediaFileType::Subtitle, self.directory.clone(), name);
        subtitle.size_bytes = bytes.len() as u64;
        subtitle.modified_ms = published
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|stamp| stamp.duration_since(UNIX_EPOCH).ok())
            .and_then(|elapsed| i64::try_from(elapsed.as_millis()).ok())
            .unwrap_or_default();
        subtitle.subtitles.push(subtitle_file_stream(
            &subtitle,
            Path::new(&self.filename)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or_default(),
        ));
        let video = PathBuf::from(&self.directory).join(&self.filename);
        // Reload inside the transaction so concurrent metadata edits are never rolled back.
        let indexed = db.write(move |tx| {
            let Some(mut item) = repo::get_item(tx, id)? else {
                return Ok(false);
            };
            if !item
                .core
                .media_files
                .iter()
                .any(|f| f.kind == MediaFileType::Video && f.path() == video)
            {
                return Ok(false);
            }
            if let Some(existing) = item
                .core
                .media_files
                .iter_mut()
                .find(|f| f.path() == subtitle.path())
            {
                *existing = subtitle;
            } else {
                item.core.media_files.push(subtitle);
            }
            repo::update_item(tx, &item)?;
            Ok(true)
        });
        Ok(indexed.unwrap_or(false))
    }
}
