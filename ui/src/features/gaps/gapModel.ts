import type { GapEpisodeDto, GapFilmDto, LibraryGapsDto, PosterDto } from "../../bindings";
import { parseTitleRef, torrentsLink, wishlistAddLink } from "../torrents/torrentsSearch";

export type View = "missing" | "upcoming" | "all";
export type Kind = "shows" | "collections";
export type Entry = GapFilmDto | GapEpisodeDto;
export interface Coverage {
  key: string;
  poster: PosterDto | null;
  kind: Kind;
  id: string;
  title: string;
  tmdbId: string | null;
  owned: number;
  seasons: number | null;
  known: boolean;
  gaps: Entry[];
  upcoming: Entry[];
}

export function calendarDay(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join("-");
}

export function identity(entry: Entry) {
  return "season" in entry
    ? "S" + String(entry.season).padStart(2, "0") + "E" + String(entry.number).padStart(2, "0")
    : entry.year > 0
      ? String(entry.year)
      : "";
}

export function coverage(
  data: LibraryGapsDto,
  today: string,
  locale: string,
  posters?: ReadonlyMap<string, PosterDto>,
) {
  const rows: Coverage[] = [];
  for (const item of [...data.shows, ...data.collections]) {
    const show = "episodes" in item;
    const kind = show ? "shows" : "collections";
    const gaps: Entry[] = [];
    const upcoming: Entry[] = [];
    for (const entry of item.missing) {
      if (entry.date && entry.date > today) upcoming.push(entry);
      else gaps.push(entry);
    }
    upcoming.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    if (show)
      gaps.sort((a, b) =>
        "season" in a && "season" in b ? a.season - b.season || a.number - b.number : 0,
      );
    rows.push({
      key: kind + "-" + item.id,
      poster: posters?.get(kind + "-" + item.id) ?? null,
      kind,
      id: item.id,
      title: item.title,
      tmdbId: show ? item.tmdbId : null,
      owned: show ? item.episodes : item.owned,
      seasons: show ? item.seasons : null,
      known: item.coverageKnown,
      gaps,
      upcoming,
    });
  }
  const order = new Intl.Collator(locale, { numeric: true, sensitivity: "base" });
  return rows.sort((a, b) => order.compare(a.title, b.title));
}

export interface Listing {
  key: string;
  row: Coverage;
  entries: Entry[];
  release?: Entry;
}

export function listing(rows: Coverage[], view: View, kind: string, text: string): Listing[] {
  const needle = text.trim().toLowerCase();
  const list: Listing[] = [];
  for (const row of rows) {
    if (kind !== "both" && row.kind !== kind) continue;
    const parent = row.title.toLowerCase().includes(needle);
    const matches = (e: Entry) =>
      parent || (identity(e) + " " + e.title).toLowerCase().includes(needle);
    if (view === "upcoming") {
      row.upcoming.forEach((release, i) => {
        if (matches(release))
          list.push({ row, release, entries: [release], key: row.key + "-" + i });
      });
    } else {
      const candidates = view === "all" ? [...row.gaps, ...row.upcoming] : row.gaps;
      const entries = candidates.filter(matches);
      if (entries.length || (view === "all" && parent)) list.push({ row, key: row.key, entries });
    }
  }
  if (view === "upcoming")
    list.sort((a, b) => (a.release?.date ?? "").localeCompare(b.release?.date ?? ""));
  return list;
}

export function gapActions(row: Coverage, entry: Entry) {
  const episode = "season" in entry;
  const ref = parseTitleRef(episode ? "show:" + row.tmdbId : "movie:" + entry.tmdbId);
  const fallback = {
    search: torrentsLink({ q: episode ? row.title : (entry.title + " " + identity(entry)).trim() }),
    wish: null,
  };
  if (!ref) return fallback;
  const title = ref.kind + ":" + ref.tmdbId;
  if (!episode) return { search: torrentsLink({ title }), wish: wishlistAddLink(ref) };
  const { airedSeason: season, airedNumber: number } = entry;
  if (
    season === null ||
    number === null ||
    !Number.isInteger(season) ||
    !Number.isInteger(number) ||
    season < 0 ||
    season > 999 ||
    number < 1 ||
    number > 9999
  )
    return fallback;
  return {
    search: torrentsLink({ title, season, episode: number }),
    wish: wishlistAddLink(ref, season, number),
  };
}
