use super::*;
use crate::repo::insert_item;
use cv_domain::{EpisodeNumber, EpisodeOrdering, Item, ItemDetail, MissingEpisode, MissingMovie};

fn memory() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    crate::schema::migrate(&mut conn).unwrap();
    conn
}

fn episode(title: &str, numbers: &[EpisodeNumber]) -> MissingEpisode {
    let mut episode = MissingEpisode {
        title: title.to_owned(),
        ..Default::default()
    };
    for n in numbers {
        episode.numbers.set(n.clone());
    }
    episode
}

#[test]
fn active_order_counts_distinct_slots_and_never_guesses_aired_numbers() {
    let conn = memory();
    let dvd = EpisodeGroup::new(EpisodeOrdering::Dvd, "Production");
    let production = |s, n| EpisodeNumber::new(dvd.clone(), s, n);
    let aired = EpisodeNumber::aired;
    let mut show = Item::show("Series");
    if let ItemDetail::Show(fields) = &mut show.detail {
        fields.episode_group = dvd.clone();
        fields.missing_episodes = vec![
            episode("Mapped", &[aired(1, 3), production(2, 5)]),
            episode("Already here", &[production(2, 1)]),
            episode("Held aired", &[aired(1, 1)]),
            episode("Aired fallback", &[aired(1, 4)]),
            episode("DVD only", &[production(2, 6)]),
            episode("Duplicate", &[production(2, 6)]),
        ];
    }
    let id = insert_item(&conn, &show).unwrap();
    for numbers in [
        vec![aired(1, 1), production(2, 1)],
        vec![aired(1, 1), production(2, 1)],
        vec![aired(0, 1)],
        vec![aired(3, 1)],
        vec![],
    ] {
        let mut local = Item::episode(id, "File");
        if let ItemDetail::Episode(fields) = &mut local.detail {
            for n in numbers {
                fields.numbers.set(n);
            }
        }
        insert_item(&conn, &local).unwrap();
    }
    let result = library_gaps(&conn).unwrap();
    let show = &result.shows[0];
    assert!(show.coverage_known);
    assert_eq!((show.seasons, show.episodes), (2, 3));
    assert_eq!(
        show.missing
            .iter()
            .map(|e| (e.season, e.number, e.aired))
            .collect::<Vec<_>>(),
        [(1, 4, Some((1, 4))), (2, 5, Some((1, 3))), (2, 6, None)]
    );
}

#[test]
fn single_member_sets_reconcile_provider_ids_title_and_year_without_fetching_details() {
    let conn = memory();
    let mut set = Item::set("Films");
    let film = |name: &str, id: &str, year| {
        let mut entry = MissingMovie {
            title: name.into(),
            year,
            ..Default::default()
        };
        entry.ids.set(id_key::TMDB, id);
        entry
    };
    if let ItemDetail::Set(fields) = &mut set.detail {
        fields.missing_movies = vec![
            film("Another translation", "23", 2000),
            film("THE ORIGINAL", "", 2000),
            film("The original", "", 2020),
        ];
        fields.upcoming_movies = Some(vec![film("Announced", "45", 2099)]);
    }
    let id = insert_item(&conn, &set).unwrap();
    let mut member = Item::movie("The Original");
    member.parent_id = Some(id);
    member.core.ids.set(id_key::TMDB, "23");
    member.core.year = 2000;
    insert_item(&conn, &member).unwrap();
    conn.execute_batch(
        "UPDATE item SET ext = '{\"extraThumbs\":false}' WHERE kind='movie';
         INSERT INTO item(kind,title,trashed_entry,parent_id)
           SELECT 'movie','Trashed',1,id FROM item WHERE kind='set';
         PRAGMA query_only = ON;",
    )
    .unwrap();
    let result = library_gaps(&conn).unwrap();
    assert_eq!(result.collections.len(), 1);
    let collection = &result.collections[0];
    assert_eq!(collection.owned, 1);
    assert_eq!(collection.missing.len(), 2);
    assert_eq!(collection.missing[0].year, 2020);
    assert_eq!(collection.missing[1].tmdb_id.as_deref(), Some("45"));
}

#[test]
fn empty_known_unknown_and_trashed_families_do_not_bleed_into_one_another() {
    let conn = memory();
    conn.execute_batch(
        "INSERT INTO item(id,kind,title,ext,trashed_entry) VALUES
          (1,'show','Unknown','{}',null),
          (2,'set','Unknown','{}',null),
          (3,'show','Complete','{\"episodeListFetched\":true}',null),
          (4,'set','Complete','{\"upcomingMovies\":[]}',null),
          (5,'show','Deleted','{}',42),
          (6,'set','Deleted','{}',42);
         INSERT INTO item(kind,title,parent_id,trashed_entry) VALUES
          ('episode','Deleted',1,10),('episode','Remaining',3,null),
          ('episode','Hidden',5,null),('movie','Hidden',6,null);
         INSERT INTO episode_number(item_id,ordering,season,episode)
          SELECT id,'aired',1,1 FROM item WHERE kind='episode';
         INSERT INTO ext_id(item_id,provider,value) VALUES (1,'tmdb','invalid');",
    )
    .unwrap();
    let result = library_gaps(&conn).unwrap();
    assert_eq!((result.shows.len(), result.collections.len()), (2, 2));
    assert!(result.shows[0].coverage_known && result.collections[0].coverage_known);
    assert!(!result.shows[1].coverage_known && !result.collections[1].coverage_known);
    assert_eq!(result.shows[0].episodes, 1);
    assert_eq!(result.shows[1].episodes, 0);
    assert_eq!(result.shows[1].tmdb_id, None);
}

#[test]
fn never_turn_malformed_provider_ids_into_title_links() {
    for invalid in ["", "0", "01", "+4", "-4", "e6", "4 ", "99999999999"] {
        assert_eq!(tmdb_id(invalid), None);
    }
    assert_eq!(tmdb_id("1234").as_deref(), Some("1234"));
}
