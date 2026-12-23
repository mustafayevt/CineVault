//! The Collection gaps workspace reads a single snapshot of library metadata.

use super::{LibraryCommandError, LibraryReader, blocking};
use serde::Serialize;
use specta::Type;

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LibraryGapsDto {
    pub shows: Vec<GapShowDto>,
    pub collections: Vec<GapCollectionDto>,
}

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GapShowDto {
    pub id: String,
    pub title: String,
    pub tmdb_id: Option<String>,
    pub seasons: u32,
    pub episodes: u32,
    pub coverage_known: bool,
    pub missing: Vec<GapEpisodeDto>,
}

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GapEpisodeDto {
    pub season: u32,
    pub number: u32,
    pub title: String,
    pub date: Option<String>,
    pub aired_season: Option<u32>,
    pub aired_number: Option<u32>,
}

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GapCollectionDto {
    pub id: String,
    pub title: String,
    pub owned: u32,
    pub coverage_known: bool,
    pub missing: Vec<GapFilmDto>,
}

#[derive(Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GapFilmDto {
    pub title: String,
    pub year: u16,
    pub tmdb_id: Option<String>,
    pub date: Option<String>,
}

/// Missing and upcoming episodes and collection films, from the library only.
pub async fn library_gaps(reader: LibraryReader) -> Result<LibraryGapsDto, LibraryCommandError> {
    blocking(move || {
        let gaps = reader.db.read(cv_db::repo::gaps::library_gaps)?;
        Ok(LibraryGapsDto {
            shows: gaps
                .shows
                .into_iter()
                .map(|show| GapShowDto {
                    id: show.id.0.to_string(),
                    title: show.title,
                    tmdb_id: show.tmdb_id,
                    seasons: show.seasons,
                    episodes: show.episodes,
                    coverage_known: show.coverage_known,
                    missing: show
                        .missing
                        .into_iter()
                        .map(|episode| GapEpisodeDto {
                            season: episode.season,
                            number: episode.number,
                            title: episode.title,
                            date: episode.date.map(|d| d.to_string()),
                            aired_season: episode.aired.map(|pair| pair.0),
                            aired_number: episode.aired.map(|pair| pair.1),
                        })
                        .collect(),
                })
                .collect(),
            collections: gaps
                .collections
                .into_iter()
                .map(|collection| GapCollectionDto {
                    id: collection.id.0.to_string(),
                    title: collection.title,
                    owned: collection.owned,
                    coverage_known: collection.coverage_known,
                    missing: collection
                        .missing
                        .into_iter()
                        .map(|film| GapFilmDto {
                            title: film.title,
                            year: film.year,
                            tmdb_id: film.tmdb_id,
                            date: film.date.map(|d| d.to_string()),
                        })
                        .collect(),
                })
                .collect(),
        })
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use cv_artwork::library_source::LibrarySources;
    use cv_db::{Database, repo::insert_item};
    use cv_domain::{
        CalendarDate, EpisodeNumber, Item, ItemDetail, MissingEpisode, MissingMovie, id_key,
    };
    use std::sync::Arc;

    #[tokio::test]
    async fn library_gaps_exports_only_titles_counts_coordinates_dates_and_ids() {
        let dir = tempfile::tempdir().unwrap();
        let db = Arc::new(Database::open(dir.path().join("library.db")).unwrap());
        let reader = LibraryReader::new(Arc::clone(&db), Arc::new(LibrarySources::new()), None);
        let (show, set) = db
            .write(|conn| {
                let mut show = Item::show("Example");
                show.core.ids.set(id_key::TMDB, "42");
                show.core.path = "private".into();
                if let ItemDetail::Show(fields) = &mut show.detail {
                    let mut episode = MissingEpisode {
                        first_aired: CalendarDate::new(2099, 1, 2),
                        title: "Premiere".into(),
                        plot: "private".into(),
                        ..Default::default()
                    };
                    episode.numbers.set(EpisodeNumber::aired(2, 3));
                    fields.missing_episodes.push(episode);
                }
                let mut set = Item::set("Films");
                if let ItemDetail::Set(fields) = &mut set.detail {
                    let mut film = MissingMovie {
                        title: "Next".into(),
                        year: 2099,
                        release_date: CalendarDate::new(2099, 2, 14),
                        poster_url: "private".into(),
                        ..Default::default()
                    };
                    film.ids.set(id_key::TMDB, "123");
                    fields.upcoming_movies = Some(vec![film]);
                }
                Ok((insert_item(conn, &show)?, insert_item(conn, &set)?))
            })
            .unwrap();
        let result = serde_json::to_value(library_gaps(reader).await.unwrap()).unwrap();
        assert_eq!(
            result,
            serde_json::json!({
                "shows": [{
                    "id": show.0.to_string(), "title": "Example", "tmdbId":"42",
                    "seasons":0,"episodes":0,"coverageKnown":true,
                    "missing":[{"season":2,"number":3,"title":"Premiere","date":"2099-01-02","airedSeason":2,"airedNumber":3}]
                }],
                "collections": [{
                    "id":set.0.to_string(),"title":"Films","owned":0,"coverageKnown":true,
                    "missing":[{"title":"Next","year":2099,"tmdbId":"123","date":"2099-02-14"}]
                }]
            })
        );
    }
}
