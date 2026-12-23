import { describe, expect, it } from "vitest";
import { release } from "./torrentHarness";
import {
  emptyProfile,
  evaluateProfile,
  loadProfiles,
  rankByProfile,
  validProfile,
} from "./releaseProfiles";

const profile = {
  ...emptyProfile(),
  name: "Living room",
  resolution: "2160p",
  codec: "HEVC",
  audio: "Atmos",
  maxGB: "20",
  minSeeders: "40",
  exclude: "ONE, BAD-TEAM",
};
describe("release preferences", () => {
  it("distinguishes unknown details, zero seeders and exact limits", () => {
    expect(evaluateProfile(profile, release({ audio: "Atmos 7.1" }))).toMatchObject({
      hits: 5,
      unknown: 0,
    });
    expect(
      evaluateProfile(profile, release({ seeders: null, codec: null, size: null })),
    ).toMatchObject({ hits: 2, unknown: 3 });
    expect(evaluateProfile(profile, release({ seeders: 0, audio: "DTS" }))).toMatchObject({
      hits: 3,
      unknown: 0,
    });
    expect(evaluateProfile({ ...profile, audio: "DTS" }, release({ audio: "DTS-HD" })).hits).toBe(
      4,
    );
  });
  it("does not exclude a title just because it contains a blocked group as a word", () => {
    for (const suffix of ["-one", "-BAD-team.mkv", "-ONE [source]"]) {
      expect(evaluateProfile(profile, release({ name: "Film.1080p" + suffix })).excluded).toBe(
        true,
      );
    }
    expect(evaluateProfile(profile, release({ name: "One.Day.1080p-ONETWO" })).excluded).toBe(
      false,
    );
  });
  it("blocks exact trailing bracketed groups, even next to extensions and tracker tags", () => {
    const prefs = { ...profile, exclude: "YTS.MX, qxr" };
    for (const name of [
      "Film.1080p-[YTS.MX]",
      "Film (2025) [1080p] [BluRay] [YTS.MX]",
      "Film.1080p-[yts.mx].mp4 [source]",
      "Film (1080p HEVC) [QxR] [TGx].torrent",
      "Film [1080p][YTS.MX].mkv",
      "Film.1080p-YTS.MX [source] [TGx]",
    ]) {
      expect(evaluateProfile(prefs, release({ name })).excluded, name).toBe(true);
    }
  });
  it("ignores partial matches, title words and ancillary bracket tags", () => {
    const prefs = { ...profile, exclude: "YTS.MX, BluRay, 1080p, source, TGx" };
    for (const name of [
      "[YTS.MX] Film.1080p-OTHER",
      "Film [YTS.MX] (2025) [BluRay] [OTHER]",
      "Film [1080p] [BluRay] [OTHER]",
      "Film.1080p-OTHER [source] [TGx]",
      "Film.1080p-[YTS.MX2]",
      "Film.1080p-[YTSxMX]",
      "Film.1080p-[also YTS.MX]",
    ]) {
      expect(evaluateProfile(prefs, release({ name })).excluded, name).toBe(false);
    }
  });
  it("breaks ties with existing sort and reports exclusions", () => {
    const good = release({ id: "good" });
    const unknown = release({ id: "unknown", codec: null });
    const bad = release({ id: "bad", codec: "AV1" });
    const tied = release({ id: "tied" });
    const blocked = release({ id: "blocked", name: "Dune-ONE" });
    const rows = [bad, unknown, good, blocked, tied];
    expect(rankByProfile(profile, rows).map((r) => r.id)).toEqual([
      "good",
      "tied",
      "unknown",
      "bad",
    ]);
    expect(rankByProfile(null, rows)).toEqual(rows);
  });
  it("handles corrupt storage and rejects invalid or empty preferences", () => {
    expect(loadProfiles("{bad")).toEqual([]);
    expect(loadProfiles(JSON.stringify([null, profile, { ...profile, codec: 3 }]))).toEqual([
      profile,
    ]);
    for (const patch of [
      { name: "  " },
      { minSeeders: "-1" },
      { minSeeders: "1.2" },
      { minGB: "25" },
      { maxGB: "0" },
      { maxGB: "1e1000" },
      { codec: "junk" },
    ]) {
      expect(validProfile({ ...profile, ...patch })).toBe(false);
    }
    expect(validProfile({ ...emptyProfile(), name: "Empty" })).toBe(false);
  });
});
