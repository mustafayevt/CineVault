import { isTauri } from "@tauri-apps/api/core";
import { commands } from "../../bindings";
import type { LibraryGapsDto } from "../../bindings";
import { syntheticShowDetail } from "../tv/syntheticTv";
import { episodeCount } from "../tv/tvFormat";

/** Sample data only for the developer gallery. The server installs the Tauri transport. */
export async function loadGaps(): Promise<LibraryGapsDto> {
  if (isTauri()) {
    const response = await commands.libraryGaps();
    if (response.status === "error") throw new Error(response.error.message);
    return response.data;
  }
  const show = syntheticShowDetail();
  return {
    shows: [
      {
        id: show.id,
        title: show.title,
        tmdbId: show.ids.find((id) => id.provider === "tmdb")?.value ?? null,
        seasons: show.seasons.filter((s) => s.number > 0).length,
        episodes: episodeCount(show.episodes),
        coverageKnown: true,
        missing: show.missing.map((e) => ({
          season: e.season,
          number: e.number,
          title: e.title,
          date: e.first_aired,
          airedSeason: e.season,
          airedNumber: e.number,
        })),
      },
    ],
    collections: [
      {
        id: "1",
        title: "The Northern Lights",
        owned: 3,
        coverageKnown: true,
        missing: [
          { title: "The Winter Crossing", year: 2019, tmdbId: null, date: "2019-11-12" },
          { title: "The Blue Hour", year: 2022, tmdbId: null, date: "2022-03-02" },
        ],
      },
      {
        id: "2",
        title: "Night Trains",
        owned: 2,
        coverageKnown: true,
        missing: [
          { title: "Last Train to Florence", year: 2015, tmdbId: null, date: "2015-02-15" },
        ],
      },
      { id: "3", title: "Expedition West", owned: 4, coverageKnown: true, missing: [] },
      { id: "4", title: "The Lost Kingdom", owned: 2, coverageKnown: false, missing: [] },
    ],
  };
}
