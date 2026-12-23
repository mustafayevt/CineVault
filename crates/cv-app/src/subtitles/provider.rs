//! OpenSubtitles.com REST v1. See https://opensubtitles.stoplight.io/docs/opensubtitles-api.
//! A download link is a short-lived capability. It never goes to the UI or receives credentials.

use std::time::Duration;

use serde_json::{Value, json};
use ureq::http::{HeaderValue, Uri};

use super::{Account, Error, Flags, Target};

const API: &str = "api.opensubtitles.com";
const JSON_LIMIT: u64 = 2 * 1024 * 1024;
const FILE_LIMIT: u64 = 4 * 1024 * 1024;

pub(super) struct Session {
    key: String,
    bearer: String,
    host: String,
    _masks: super::Masks,
}

pub(super) struct Hit {
    pub file: u32,
    pub release: String,
    pub title: String,
    pub flags: Flags,
    pub downloads: u32,
    pub matched: bool,
}

pub(super) trait Provider {
    fn login(&self, account: &Account) -> Result<Session, Error>;
    fn search(
        &self,
        session: &Session,
        target: &Target,
        language: &str,
        forced: bool,
        sdh: bool,
    ) -> Result<Vec<Hit>, Error>;
    fn download(&self, session: &Session, file: u32) -> Result<Vec<u8>, Error>;
}

pub(super) struct Api;

fn client() -> ureq::Agent {
    ureq::Agent::config_builder()
        .https_only(true)
        .max_redirects(0)
        .timeout_connect(Some(Duration::from_secs(8)))
        .timeout_global(Some(Duration::from_secs(25)))
        .user_agent(concat!("CineVault v", env!("CARGO_PKG_VERSION")))
        .build()
        .into()
}

fn secret(text: &str) -> Result<HeaderValue, Error> {
    let mut header = HeaderValue::from_str(text).map_err(|_| Error::Credentials)?;
    header.set_sensitive(true);
    Ok(header)
}

fn read(
    result: Result<ureq::http::Response<ureq::Body>, ureq::Error>,
    limit: u64,
) -> Result<Vec<u8>, Error> {
    let mut response = result.map_err(|error| match error {
        ureq::Error::StatusCode(401 | 403) => Error::Credentials,
        ureq::Error::StatusCode(429 | 402 | 406) => Error::Quota,
        _ => Error::Provider,
    })?;
    if !response.status().is_success() {
        return Err(Error::Provider);
    }
    response
        .body_mut()
        .with_config()
        .limit(limit)
        .read_to_vec()
        .map_err(|_| Error::Invalid)
}

fn post(
    host: &str,
    path: &str,
    key: &str,
    token: Option<&str>,
    body: &Value,
) -> Result<Value, Error> {
    let mut request = client()
        .post(format!("https://{host}/api/v1/{path}"))
        .header("Api-Key", secret(key)?)
        .header("Accept", "application/json")
        .header("Content-Type", "application/json");
    if let Some(token) = token {
        request = request.header("Authorization", secret(token)?);
    }
    let bytes = read(request.send(body.to_string().as_bytes()), JSON_LIMIT)?;
    serde_json::from_slice(&bytes).map_err(|_| Error::Invalid)
}

pub(super) fn login_reply(key: &str, data: &Value) -> Result<Session, Error> {
    let token = data["token"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() < 8192)
        .ok_or(Error::Credentials)?;
    let host = data["base_url"]
        .as_str()
        .unwrap_or(API)
        .trim_start_matches("https://")
        .trim_end_matches('/');
    if !matches!(host, API | "vip-api.opensubtitles.com") {
        return Err(Error::Invalid);
    }
    Ok(Session {
        key: key.to_owned(),
        bearer: format!("Bearer {token}"),
        host: host.to_owned(),
        _masks: super::Masks::new(&[key, token]),
    })
}

fn query(target: &Target, language: &str, forced: bool, sdh: bool) -> Vec<(&'static str, String)> {
    let episode = target.number.is_some();
    let mut params = vec![
        ("languages", language.to_owned()),
        ("type", if episode { "episode" } else { "movie" }.into()),
        ("order_by", "download_count".into()),
        ("order_direction", "desc".into()),
        (
            "foreign_parts_only",
            if forced { "only" } else { "include" }.into(),
        ),
        (
            "hearing_impaired",
            if sdh { "only" } else { "include" }.into(),
        ),
    ];
    if let Some((season, episode)) = target.number {
        params.push(("season_number", season.to_string()));
        params.push(("episode_number", episode.to_string()));
    }
    if let Some(id) = target.imdb {
        params.push((
            if episode { "parent_imdb_id" } else { "imdb_id" },
            id.to_string(),
        ));
    } else if let Some(id) = target.tmdb {
        params.push((
            if episode { "parent_tmdb_id" } else { "tmdb_id" },
            id.to_string(),
        ));
    } else {
        params.push(("query", target.title.clone()));
        if !episode && target.year != 0 {
            params.push(("year", target.year.to_string()));
        }
    }
    if let Some(hash) = target.fingerprint() {
        params.push(("moviehash", hash));
        params.push(("moviehash_match", "include".into()));
    }
    params
}

fn text(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .filter(|c| !c.is_control())
        .take(220)
        .collect()
}

fn number(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|n| u32::try_from(n).ok())
}

fn hits(
    bytes: &[u8],
    target: &Target,
    language: &str,
    forced: bool,
    sdh: bool,
) -> Result<Vec<Hit>, Error> {
    let response: Value = serde_json::from_slice(bytes).map_err(|_| Error::Invalid)?;
    let mut results = Vec::new();
    for result in response["data"]
        .as_array()
        .ok_or(Error::Invalid)?
        .iter()
        .take(100)
    {
        let a = &result["attributes"];
        let flags = Flags {
            forced: a["foreign_parts_only"].as_bool().unwrap_or(false),
            sdh: a["hearing_impaired"].as_bool().unwrap_or(false),
        };
        if !a["language"]
            .as_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(language))
            || (forced && !flags.forced)
            || (sdh && !flags.sdh)
        {
            continue;
        }
        let feature = &a["feature_details"];
        let (imdb, tmdb) = if target.number.is_some() {
            ("parent_imdb_id", "parent_tmdb_id")
        } else {
            ("imdb_id", "tmdb_id")
        };
        // Don't offer a mismatched release just because the provider returned it for a hash.
        if target
            .imdb
            .zip(feature[imdb].as_u64())
            .is_some_and(|(expected, found)| found != 0 && expected != found)
            || target
                .tmdb
                .zip(feature[tmdb].as_u64())
                .is_some_and(|(expected, found)| found != 0 && expected != found)
        {
            continue;
        }
        if let Some((season, episode)) = target.number {
            if number(&feature["season_number"]) != Some(season)
                || number(&feature["episode_number"]) != Some(episode)
            {
                continue;
            }
        } else if feature["feature_type"] == "Episode" {
            continue;
        }
        // A multi-disc subtitle is not a single usable track for a one-file video.
        let Some([file]) = a["files"].as_array().map(Vec::as_slice) else {
            continue;
        };
        let Some(id) = number(&file["file_id"]).filter(|n| *n > 0) else {
            continue;
        };
        let mut release = text(&a["release"]);
        if release.is_empty() {
            release = text(&file["file_name"]);
        }
        let title = text(&feature["title"]);
        if title.is_empty() && release.is_empty() {
            continue;
        }
        let year = number(&feature["year"]);
        results.push(Hit {
            file: id,
            flags,
            title: year.map_or_else(|| title.clone(), |y| format!("{title} ({y})")),
            release,
            downloads: number(&a["download_count"]).unwrap_or_default(),
            matched: a["moviehash_match"].as_bool().unwrap_or(false),
        });
    }
    results.sort_by_key(|r| (!r.matched, std::cmp::Reverse(r.downloads)));
    Ok(results)
}

fn download_url(raw: &str) -> Result<Uri, Error> {
    let uri = raw.parse::<Uri>().map_err(|_| Error::Invalid)?;
    let authority = uri.authority().ok_or(Error::Invalid)?.as_str();
    if uri.scheme_str() != Some("https")
        || !authority
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-'))
        || !(authority.ends_with(".opensubtitles.com") || authority == "opensubtitles.com")
    {
        return Err(Error::Invalid);
    }
    Ok(uri)
}

impl Provider for Api {
    fn login(&self, account: &Account) -> Result<Session, Error> {
        let data = post(
            API,
            "login",
            &account.key,
            None,
            &json!({"username":account.username,"password":account.password}),
        )?;
        login_reply(&account.key, &data)
    }

    fn search(
        &self,
        session: &Session,
        target: &Target,
        language: &str,
        forced: bool,
        sdh: bool,
    ) -> Result<Vec<Hit>, Error> {
        let request = client()
            .get(format!("https://{}/api/v1/subtitles", session.host))
            .header("Api-Key", secret(&session.key)?)
            .header("Authorization", secret(&session.bearer)?)
            .header("Accept", "application/json")
            .query_pairs(query(target, language, forced, sdh));
        hits(
            &read(request.call(), JSON_LIMIT)?,
            target,
            language,
            forced,
            sdh,
        )
    }

    fn download(&self, session: &Session, file: u32) -> Result<Vec<u8>, Error> {
        let data = post(
            &session.host,
            "download",
            &session.key,
            Some(&session.bearer),
            &json!({"file_id":file, "sub_format":"srt"}),
        )?;
        let raw = data["link"].as_str().ok_or(Error::Invalid)?;
        let url = download_url(raw)?;
        read(client().get(url).call(), FILE_LIMIT)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn signed_links_and_api_hosts_are_constrained() {
        assert!(download_url("https://www.opensubtitles.com/download/one.srt").is_ok());
        for url in [
            "file:///tmp/a.srt",
            "http://dl.opensubtitles.com/a.srt",
            "https://opensubtitles.com.evil.test/a",
            "https://ab@www.opensubtitles.com/file",
            "https://127.0.0.1/local",
            "https://dl.opensubtitles.com:8000/file",
        ] {
            assert!(download_url(url).is_err());
        }
        assert!(
            login_reply(
                "example",
                &json!({"token":"fixture-token","base_url":"attacker.test"})
            )
            .is_err()
        );
    }

    #[test]
    fn movie_search_sends_ids_or_title_and_filters_out_conflicting_matches() {
        let mut target = super::super::tests::fake_target();
        let params = query(&target, "pt-BR", false, false);
        assert!(params.contains(&("imdb_id", "12345".to_string())));
        assert!(!params.iter().any(|(key, _)| *key == "query"));
        let row = |id| json!({"attributes":{"language":"pt-br","feature_details":{"imdb_id":id,"title":"Summit"},"files":[{"file_id":id}]}});
        let reply = json!({"data":[row(12345), row(12340)]});
        let found = hits(reply.to_string().as_bytes(), &target, "pt-BR", false, false).unwrap();
        assert_eq!(
            found.iter().map(|hit| hit.file).collect::<Vec<_>>(),
            [12345]
        );
        target.imdb = None;
        let params = query(&target, "fr", false, false);
        assert!(params.contains(&("query", "Summit".to_string())));
        assert!(params.contains(&("year", "2025".to_string())));
    }

    #[test]
    fn search_matches_the_requested_episode_and_flags_and_prefers_the_video_hash() {
        let mut target = super::super::tests::fake_target();
        target.number = Some((2, 4));
        let params = query(&target, "fr", false, true);
        assert!(params.contains(&("parent_imdb_id", "12345".to_string())));
        assert!(params.contains(&("season_number", "2".to_string())));
        assert!(params.contains(&("episode_number", "4".to_string())));
        let row = |id, language, episode, sdh, matched| {
            json!({"attributes":{
                "language":language, "hearing_impaired":sdh, "foreign_parts_only":false,
                "release":"Summit.1080p","moviehash_match":matched, "download_count":100-id,
                "feature_details":{"season_number":2,"episode_number":episode,"title":"Snow"},
                "files":[{"file_id":id,"file_name":"../../never-a-path.srt"}]
            }})
        };
        let reply = json!({"data":[row(1,"fr",4,true,false),row(2,"de",4,true,true),
          row(3,"fr",3,true,true),row(4,"fr",4,false,true),row(5,"fr",4,true,true)]});
        let found = hits(reply.to_string().as_bytes(), &target, "fr", false, true).unwrap();
        assert_eq!(found.iter().map(|hit| hit.file).collect::<Vec<_>>(), [5, 1]);
        assert!(
            hits(reply.to_string().as_bytes(), &target, "fr", true, true)
                .unwrap()
                .is_empty()
        );
        assert!(hits(b"<html>", &target, "fr", false, true).is_err());
    }
}
