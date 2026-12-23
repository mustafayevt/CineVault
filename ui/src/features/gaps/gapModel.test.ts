import { describe, expect, it } from "vitest";
import type { LibraryGapsDto } from "../../bindings";
import { calendarDay, coverage, gapActions, listing } from "./gapModel";

const today = "2027-01-12";
const episode = {
  season: 2,
  number: 5,
  airedSeason: 1,
  airedNumber: 22,
  title: "Crossing",
  date: today,
};
const movie = { title: "Ice", date: "2025-06-01", year: 2025, tmdbId: "29" };
const source: LibraryGapsDto = {
  shows: [
    {
      id: "1",
      title: "Clouds",
      tmdbId: "15",
      seasons: 2,
      episodes: 9,
      coverageKnown: true,
      missing: [
        { ...episode, number: 7, date: "2027-01-14", title: "Flight" },
        episode,
        { ...episode, number: 6, date: null, title: "Ash" },
      ],
    },
  ],
  collections: [
    {
      id: "1",
      title: "Lights",
      owned: 2,
      coverageKnown: true,
      missing: [movie, { ...movie, title: "Snow", date: "2027-01-13", tmdbId: "81" }],
    },
    { id: "2", title: "Sea", owned: 1, coverageKnown: false, missing: [] },
  ],
};
const rows = coverage(source, today, "en");
describe("Missing titles", () => {
  it("never borrows a show cover for a collection with the same id", () => {
    const poster = { key: "1".repeat(32), thumbhash: null, ambient: null };
    const rows = coverage(source, today, "en", new Map([["shows-1", poster]]));
    expect(rows.find((row) => row.kind === "shows")?.poster).toBe(poster);
    expect(rows.find((row) => row.kind === "collections")?.poster).toBeNull();
  });
  it("uses the local date including the boundary itself and lists the next releases in order", () => {
    expect(calendarDay(new Date(2027, 0, 12, 0, 1))).toBe(today);
    const later = listing(rows, "upcoming", "both", "");
    expect(later.map((i) => i.release?.title)).toEqual(["Snow", "Flight"]);
    expect(rows[0]?.gaps.map((i) => i.title)).toEqual(["Crossing", "Ash"]);
    expect(listing(coverage(source, "2027-01-13", "en"), "upcoming", "both", "")).toHaveLength(1);
  });
  it("separates unknown coverage, finds by parent or child and keeps TV and set IDs distinct", () => {
    expect(listing(rows, "all", "both", "").at(-1)?.row.known).toBe(false);
    expect(listing(rows, "missing", "both", "").map((i) => i.key)).toEqual([
      "shows-1",
      "collections-1",
    ]);
    expect(listing(rows, "missing", "shows", "s02e05")[0]?.entries).toEqual([episode]);
    expect(listing(rows, "missing", "collections", "lights")[0]?.entries).toEqual([movie]);
    expect(listing(rows, "missing", "shows", "ASH")[0]?.entries).toHaveLength(1);
    expect(listing(rows, "missing", "shows", "flight")).toHaveLength(0);
  });
  it("scopes to the aired number and does not guess when evidence is absent", () => {
    if (!rows[0] || !rows[1]) throw new Error("missing fixture");
    const urls = gapActions(rows[0], episode);
    expect(urls.search).toBe("/torrents?title=show%3A15&season=1&episode=22");
    expect(urls.wish).toBe("/torrents/wishlist?add=show%3A15&season=1&episode=22");
    for (const airedNumber of [null, 0, 10000])
      expect(gapActions(rows[0], { ...episode, airedNumber })).toEqual({
        search: "/torrents?q=Clouds",
        wish: null,
      });
    expect(gapActions(rows[1], movie).wish).toBe("/torrents/wishlist?add=movie%3A29");
    expect(gapActions(rows[1], { ...movie, tmdbId: "0" })).toEqual({
      search: "/torrents?q=Ice+2025",
      wish: null,
    });
  });
});
