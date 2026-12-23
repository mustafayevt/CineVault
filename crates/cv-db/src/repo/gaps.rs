//! Library-wide gap review. Two ordered cursors share a read snapshot. Only a single
//! family's identifiers and episode slots are needed at once. No detail, video,
//! artwork, person or provider reads are involved.

use std::collections::HashSet;

use cv_domain::{CalendarDate, EpisodeGroup, EpisodeNumbers, ItemId, ProviderIds, id_key};
use rusqlite::Connection;
use serde::Deserialize;

use super::codec::parse_group;
use crate::DbResult;

#[derive(Debug, Default)]
pub struct LibraryGaps {
    pub shows: Vec<GapShow>,
    pub collections: Vec<GapCollection>,
}

#[derive(Debug)]
pub struct GapShow {
    pub id: ItemId,
    pub title: String,
    pub tmdb_id: Option<String>,
    pub seasons: u32,
    pub episodes: u32,
    pub coverage_known: bool,
    pub missing: Vec<GapEpisode>,
}

#[derive(Debug)]
pub struct GapEpisode {
    pub season: u32,
    pub number: u32,
    pub title: String,
    pub date: Option<CalendarDate>,
    pub aired: Option<(u32, u32)>,
}

#[derive(Debug)]
pub struct GapCollection {
    pub id: ItemId,
    pub title: String,
    pub owned: u32,
    pub coverage_known: bool,
    pub missing: Vec<GapFilm>,
}

#[derive(Debug)]
pub struct GapFilm {
    pub title: String,
    pub year: u16,
    pub tmdb_id: Option<String>,
    pub date: Option<CalendarDate>,
}

// Deserialize only the parts of item.ext that this view uses. In particular, skip
// plots and poster URLs even for long episode lists.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Lists {
    episode_list_fetched: bool,
    missing_episodes: Vec<Episode>,
    missing_movies: Vec<Film>,
    upcoming_movies: Option<Vec<Film>>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Episode {
    numbers: EpisodeNumbers,
    title: String,
    first_aired: Option<CalendarDate>,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Film {
    title: String,
    year: u16,
    ids: ProviderIds,
    release_date: Option<CalendarDate>,
}

fn tmdb_id(value: &str) -> Option<String> {
    // Accept exactly the positive decimal ids used by torrent title links.
    ((1..=10).contains(&value.len())
        && !value.starts_with('0')
        && value.bytes().all(|b| b.is_ascii_digit()))
    .then(|| value.to_owned())
}

fn count(n: usize) -> u32 {
    u32::try_from(n).unwrap_or(u32::MAX)
}

#[derive(Default)]
struct Slots {
    shown: HashSet<(u32, u32)>,
    aired: HashSet<(u32, u32)>,
}

impl Slots {
    fn gaps(&self, active: &EpisodeGroup, episodes: Vec<Episode>) -> Vec<GapEpisode> {
        let mut seen = HashSet::new();
        let mut missing = Vec::new();
        for episode in episodes {
            let Some(display) = episode
                .numbers
                .display(active)
                .or_else(|| episode.numbers.iter().next())
            else {
                continue;
            };
            let key = (display.season, display.episode);
            let aired = episode
                .numbers
                .get(&EpisodeGroup::aired())
                .map(|n| (n.season, n.episode));
            if self.shown.contains(&key)
                || aired.is_some_and(|n| self.aired.contains(&n))
                || !seen.insert(key)
            {
                continue;
            }
            missing.push(GapEpisode {
                season: display.season,
                number: display.episode,
                title: episode.title,
                date: episode.first_aired,
                aired,
            });
        }
        missing.sort_by_key(|row| (row.season, row.number));
        missing
    }
}

struct Member {
    title: String,
    year: u16,
    tmdb: Option<String>,
    imdb: Option<String>,
}

impl Member {
    // Follow the collection page's provider-id or title/year matching rule.
    fn owns(&self, film: &Film, title: &str) -> bool {
        film.ids
            .get(id_key::TMDB)
            .is_some_and(|id| !id.is_empty() && self.tmdb.as_deref() == Some(id))
            || film
                .ids
                .get(id_key::IMDB)
                .is_some_and(|id| !id.is_empty() && self.imdb.as_deref() == Some(id))
            || (!title.is_empty()
                && title == self.title
                && (film.year == 0 || self.year == 0 || film.year == self.year))
    }
}

fn film_gaps(members: &[Member], lists: Lists) -> Vec<GapFilm> {
    let mut missing = Vec::new();
    for film in lists
        .missing_movies
        .into_iter()
        .chain(lists.upcoming_movies.into_iter().flatten())
    {
        let title = film.title.trim().to_lowercase();
        if members.iter().any(|m| m.owns(&film, &title)) {
            continue;
        }
        missing.push(GapFilm {
            title: film.title,
            year: film.year,
            tmdb_id: film.ids.get(id_key::TMDB).and_then(tmdb_id),
            date: film.release_date,
        });
    }
    missing.sort_by_key(|row| {
        row.date.map_or((i32::from(row.year), 0, 0), |d| {
            (d.year(), d.month(), d.day())
        })
    });
    missing
}

/// Parent rows and child rows are ordered by the same key. Both cursors remain
/// open until the scan ends, keeping the lists and counts in one SQLite snapshot.
pub fn library_gaps(conn: &Connection) -> DbResult<LibraryGaps> {
    // Order small parent ids first so SQLite need not sort whole ext documents.
    let mut parents = conn.prepare_cached(
        "SELECT p.id, p.kind, p.title, p.episode_group, p.ext, t.value
           FROM item p
           LEFT JOIN ext_id t ON t.item_id = p.id AND t.provider = 'tmdb'
          WHERE p.id IN (SELECT id FROM item WHERE kind IN ('show', 'set')) AND p.trashed_entry IS NULL
          ORDER BY p.id",
    )?;
    // A single predicate lets the planner walk item_parent directly instead
    // of sorting separate episode and movie scans into parent order.
    let mut children = conn.prepare_cached(
        "SELECT c.parent_id, a.season, a.episode, f.season, f.episode,
                c.title, c.year, t.value, i.value
           FROM item c
           JOIN item p ON p.id = c.parent_id
           LEFT JOIN episode_number a ON c.kind = 'episode' AND a.item_id = c.id
              AND (CASE WHEN a.group_name = '' OR a.ordering = 'aired' THEN a.ordering
                        ELSE a.ordering || ':' || a.group_name END) = p.episode_group
           LEFT JOIN episode_number f ON c.kind = 'episode' AND f.item_id = c.id AND f.ordering = 'aired'
           LEFT JOIN ext_id t ON c.kind = 'movie' AND t.item_id = c.id AND t.provider = 'tmdb'
           LEFT JOIN ext_id i ON c.kind = 'movie' AND i.item_id = c.id AND i.provider = 'imdb'
          WHERE c.trashed_entry IS NULL AND p.trashed_entry IS NULL
            AND c.kind = CASE p.kind WHEN 'show' THEN 'episode' WHEN 'set' THEN 'movie' END
          ORDER BY c.parent_id"
    )?;
    let mut parents = parents.query([])?;
    let mut children = children.query([])?;
    // Step the parent first. Its cursor anchors the snapshot even if there
    // are no children and the second cursor immediately reaches SQLITE_DONE.
    let mut owner = parents.next()?;
    let mut next = children.next()?;
    let mut result = LibraryGaps::default();
    while let Some(parent) = owner {
        let id = ItemId(parent.get(0)?);
        let show = parent.get::<_, String>(1)? == "show";
        let title = parent.get(2)?;
        let lists: Lists = serde_json::from_str(&parent.get::<_, String>(4)?)?;
        let mut slots = Slots::default();
        let mut members = Vec::new();
        while let Some(child) = next {
            if child.get::<_, i64>(0)? != id.0 {
                break;
            }
            if show {
                let active = child.get::<_, Option<u32>>(1)?.zip(child.get(2)?);
                let aired = child.get::<_, Option<u32>>(3)?.zip(child.get(4)?);
                slots.shown.extend(active.or(aired));
                slots.aired.extend(aired);
            } else {
                members.push(Member {
                    title: child.get::<_, String>(5)?.trim().to_lowercase(),
                    year: child.get(6)?,
                    tmdb: child.get(7)?,
                    imdb: child.get(8)?,
                });
            }
            next = children.next()?;
        }
        if show {
            let active = parse_group(&parent.get::<_, String>(3)?)?;
            let seasons = slots
                .shown
                .iter()
                .filter_map(|&(s, _)| (s > 0).then_some(s))
                .collect::<HashSet<_>>();
            result.shows.push(GapShow {
                id,
                title,
                tmdb_id: parent
                    .get::<_, Option<String>>(5)?
                    .as_deref()
                    .and_then(tmdb_id),
                seasons: count(seasons.len()),
                episodes: count(slots.shown.len()),
                coverage_known: lists.episode_list_fetched || !lists.missing_episodes.is_empty(),
                missing: slots.gaps(&active, lists.missing_episodes),
            });
        } else {
            result.collections.push(GapCollection {
                id,
                title,
                owned: count(members.len()),
                coverage_known: lists.upcoming_movies.is_some() || !lists.missing_movies.is_empty(),
                missing: film_gaps(&members, lists),
            });
        }
        owner = parents.next()?;
    }
    result
        .shows
        .sort_by_cached_key(|row| row.title.to_lowercase());
    result
        .collections
        .sort_by_cached_key(|row| row.title.to_lowercase());
    Ok(result)
}

#[cfg(test)]
mod tests;
