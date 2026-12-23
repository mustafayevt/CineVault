use super::*;
use std::time::UNIX_EPOCH;

pub(super) fn fake_target() -> Target {
    Target {
        title: "Summit".into(),
        filename: "Summit.mkv".into(),
        number: None,
        tracks: vec![],
        tmdb: None,
        imdb: Some(12345),
        year: 2025,
        path: "Summit.mkv".into(),
        directory: String::new(),
        modified: UNIX_EPOCH,
        length: 0,
    }
}

use cv_db::repo;
use cv_domain::{EpisodeNumber, Item, ItemDetail, MediaFile, MediaFileType, SourceKind};
use std::path::PathBuf;

const VALID: &[u8] = b"1\r\n00:00:00,001 --> 00:00:01,500\r\nA quiet room.\r\n";
const SDH: Flags = Flags {
    forced: false,
    sdh: true,
};

struct Fixture {
    race: Option<PathBuf>,
}

impl Provider for Fixture {
    fn login(&self, account: &Account) -> Result<Session, Error> {
        if account.username == "deny" {
            return Err(Error::Credentials);
        }
        provider::login_reply(
            &account.key,
            &serde_json::json!({"token":"fixture-access-token"}),
        )
    }

    fn search(
        &self,
        _: &Session,
        _: &Target,
        _: &str,
        _: bool,
        _: bool,
    ) -> Result<Vec<provider::Hit>, Error> {
        Ok(vec![provider::Hit {
            file: 42,
            release: "../../../never-a-local-name".into(),
            title: "Summit".into(),
            flags: SDH,
            downloads: 15,
            matched: true,
        }])
    }

    fn download(&self, _: &Session, file: u32) -> Result<Vec<u8>, Error> {
        assert_eq!(file, 42);
        if let Some(race) = &self.race {
            std::fs::write(race, b"personal subtitle").unwrap();
        }
        Ok(VALID.to_vec())
    }
}

fn account() -> Account {
    Account {
        key: "fake-subtitles-key-123".into(),
        username: "example-subtitle-account".into(),
        password: "fake-local-password-123".into(),
    }
}

struct Lab {
    db: Database,
    service: SubtitleService,
    settings: SettingsService,
    id: ItemId,
    dir: tempfile::TempDir,
}

impl Lab {
    fn open(episode: bool) -> Self {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().to_string_lossy().to_string();
        std::fs::write(dir.path().join("Summit.mkv"), b"the original video").unwrap();
        let db = Database::open(dir.path().join("library.db")).unwrap();
        let id = db
            .write(move |tx| {
                let kind = if episode {
                    SourceKind::Tv
                } else {
                    SourceKind::Movie
                };
                repo::data_sources::insert_source(tx, kind, &root)?;
                let mut item = if episode {
                    let mut show = Item::show("Summit");
                    show.core.data_source = root.clone();
                    show.core.ids.set("imdb", "tt0012345");
                    let show_id = repo::insert_item(tx, &show)?;
                    let mut item = Item::episode(show_id, "Snow");
                    if let ItemDetail::Episode(e) = &mut item.detail {
                        e.numbers.set(EpisodeNumber::aired(2, 4));
                    }
                    item
                } else {
                    Item::movie("Summit")
                };
                item.core.data_source = root.clone();
                item.core.path = root.clone();
                item.core.media_files.push(MediaFile::new(
                    MediaFileType::Video,
                    root,
                    "Summit.mkv",
                ));
                repo::insert_item(tx, &item)
            })
            .unwrap();
        let settings = SettingsService::in_memory("fixture");
        let service = SubtitleService::new(Arc::new(SecretStore::in_memory()));
        service
            .configure_with(Some(account()), &Fixture { race: None })
            .unwrap();
        Self {
            db,
            service,
            settings,
            id,
            dir,
        }
    }

    fn pick(&self) -> ResultRow {
        self.service
            .search_with(
                &self.db,
                &self.settings,
                self.id,
                "fr",
                SDH,
                &Fixture { race: None },
            )
            .unwrap()
            .remove(0)
    }

    fn download(&self, token: &str, race: Option<PathBuf>) -> Result<Saved, Error> {
        self.service.download_with(
            &self.db,
            &ChangeHub::new(Duration::ZERO),
            self.id,
            token,
            &Fixture { race },
        )
    }
}

#[test]
fn both_title_types_get_a_named_sidecar_and_immediately_visible_flags() {
    for episode in [false, true] {
        let lab = Lab::open(episode);
        let target = lab.service.inspect(&lab.db, lab.id).unwrap();
        if episode {
            assert_eq!(target.imdb, Some(12345));
            assert_eq!(target.number, Some((2, 4)));
            assert_eq!(target.title, "Summit");
        }
        let pick = lab.pick();
        assert_eq!(pick.name, "Summit.fra.sdh.srt");
        let saved = lab.download(&pick.token, None).unwrap();
        assert!(saved.indexed);
        assert_eq!(
            std::fs::read(lab.dir.path().join(saved.name)).unwrap(),
            VALID
        );
        assert_eq!(
            std::fs::read(lab.dir.path().join("Summit.mkv")).unwrap(),
            b"the original video"
        );
        let stored = lab.service.inspect(&lab.db, lab.id).unwrap();
        assert_eq!(
            stored.tracks,
            vec![Track {
                language: "fr".into(),
                external: true,
                flags: SDH
            }]
        );
        assert_eq!(lab.download(&pick.token, None).err(), Some(Error::Stale));
        assert!(lab.pick().exists);
    }
}

#[test]
fn racing_write_and_preexisting_subtitle_keep_the_original_bytes() {
    let lab = Lab::open(false);
    let pick = lab.pick();
    let name = lab.dir.path().join(&pick.name);
    assert_eq!(
        lab.download(&pick.token, Some(name.clone())).err(),
        Some(Error::Conflict)
    );
    assert_eq!(lab.download(&pick.token, None).err(), Some(Error::Conflict));
    assert_eq!(std::fs::read(name).unwrap(), b"personal subtitle");
    assert!(
        lab.service
            .inspect(&lab.db, lab.id)
            .unwrap()
            .tracks
            .is_empty()
    );
    assert!(!std::fs::read_dir(lab.dir.path()).unwrap().any(|e| {
        e.unwrap()
            .file_name()
            .to_string_lossy()
            .ends_with(".cvpart")
    }));
}

#[test]
fn rejects_a_stale_video_a_forged_choice_and_untrusted_language() {
    let lab = Lab::open(false);
    let pick = lab.pick();
    assert_eq!(lab.download("../../x", None).err(), Some(Error::Stale));
    std::fs::write(lab.dir.path().join("Summit.mkv"), b"replacement").unwrap();
    assert_eq!(lab.download(&pick.token, None).err(), Some(Error::Stale));
    assert!(!lab.dir.path().join(pick.name).exists());
    assert_eq!(
        lab.service
            .search_with(
                &lab.db,
                &lab.settings,
                lab.id,
                "../../x",
                SDH,
                &Fixture { race: None }
            )
            .err(),
        Some(Error::Invalid)
    );
}

#[cfg(unix)]
#[test]
fn a_redirected_video_cannot_select_an_outside_destination() {
    let lab = Lab::open(false);
    let outside = tempfile::tempdir().unwrap();
    let elsewhere = outside.path().join("elsewhere.mkv");
    std::fs::write(&elsewhere, b"outside").unwrap();
    let file = lab.dir.path().join("Summit.mkv");
    std::fs::remove_file(&file).unwrap();
    std::os::unix::fs::symlink(elsewhere, file).unwrap();
    assert_eq!(
        lab.service.inspect(&lab.db, lab.id).err(),
        Some(Error::Unavailable)
    );
}

#[test]
fn account_updates_use_the_injected_store_and_never_partially_replace_credentials() {
    let lab = Lab::open(false);
    let other = SubtitleService::new(Arc::new(SecretStore::in_memory()));
    assert!(!other.configured().unwrap());
    let api = Fixture { race: None };
    assert_eq!(
        lab.service.configure_with(
            Some(Account {
                username: "deny".into(),
                ..account()
            }),
            &api
        ),
        Err(Error::Credentials)
    );
    let secret = lab.service.secrets.get(ACCOUNT).unwrap().unwrap();
    let kept: Account = serde_json::from_str(secret.expose()).unwrap();
    assert_eq!(kept.username, account().username);
    assert!(!crate::redact::redact(&kept.key).contains(&kept.key));
    assert!(lab.settings.values().is_empty());
    let pick = lab.pick();
    lab.service.configure_with(None, &api).unwrap();
    assert!(!lab.service.configured().unwrap());
    assert_eq!(lab.download(&pick.token, None).err(), Some(Error::Stale));
}

#[test]
fn accepts_timed_utf8_and_rejects_bad_content_and_oversized_files() {
    assert!(validate_srt(VALID).is_ok());
    assert!(validate_srt("\u{feff}1\n00:00:00,001 --> 00:00:01,500\nNeige.\n\n2\n00:00:01,510 --> 00:00:02,000\nFin.".as_bytes()).is_ok());
    for bytes in [
        b"".as_slice(),
        b"PK\x03\x04",
        b"<html>unexpected</html>",
        b"\xff",
        b"00:00:10,000 --> 00:00:02,000\nreverse",
        b"1\n00:00:00,000 --> 00:00:01,000\n",
    ] {
        assert_eq!(validate_srt(bytes), Err(Error::Invalid));
    }
    assert_eq!(
        validate_srt(&vec![0u8; 4 * 1024 * 1024 + 1]),
        Err(Error::Invalid)
    );
}

#[test]
fn fingerprint_reads_only_the_head_and_tail_with_little_endian_wrapping() {
    let lab = Lab::open(false);
    let mut video = vec![0; 3 * 65536];
    video[..8].copy_from_slice(&u64::MAX.to_le_bytes());
    video[65536] = 5; // Not included in the hash.
    video[2 * 65536] = 2;
    std::fs::write(lab.dir.path().join("Summit.mkv"), video).unwrap();
    let target = lab.service.inspect(&lab.db, lab.id).unwrap();
    assert_eq!(target.fingerprint().as_deref(), Some("0000000000030001"));
}

#[test]
fn ambiguous_episode_and_unregistered_source_are_unavailable() {
    let lab = Lab::open(true);
    let id = lab.id;
    lab.db
        .write(move |tx| {
            let mut item = repo::get_item(tx, id)?.unwrap();
            if let ItemDetail::Episode(e) = &mut item.detail {
                e.multi_episode = true;
            }
            repo::update_item(tx, &item)?;
            Ok(())
        })
        .unwrap();
    assert_eq!(
        lab.service.inspect(&lab.db, lab.id).err(),
        Some(Error::Unsupported)
    );

    let movie = Lab::open(false);
    let id = movie.id;
    movie
        .db
        .write(move |tx| {
            let mut item = repo::get_item(tx, id)?.unwrap();
            item.core.data_source = String::from("not-a-registered-source");
            repo::update_item(tx, &item)?;
            Ok(())
        })
        .unwrap();
    assert_eq!(
        movie.service.inspect(&movie.db, id).err(),
        Some(Error::Unavailable)
    );
}
