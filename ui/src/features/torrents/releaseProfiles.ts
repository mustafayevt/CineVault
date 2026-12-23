import type { TorrentRelease } from "./torrentBackend";

export const choices = {
  resolution: ["2160p", "1080p", "720p", "480p"],
  source: ["Remux", "BluRay", "WEB-DL", "WEBRip", "HDTV", "DVD"],
  codec: ["HEVC", "AVC", "AV1", "XviD"],
  hdr: ["DV", "HDR10+", "HDR10", "HLG"],
  audio: ["Atmos", "TrueHD", "DTS-HD", "DTS", "DD+", "AC3", "AAC"],
};
export const technical = Object.keys(choices) as (keyof typeof choices)[];
export const limits = ["minGB", "maxGB", "minSeeders"] as const;
export type Criterion = keyof typeof choices | (typeof limits)[number];
export type ReleaseProfile = Record<Criterion | "name" | "exclude", string>;
export const PROFILE_KEY = "cinevault.torrents.profiles.v1";
export const emptyProfile = (): ReleaseProfile => ({
  name: "",
  resolution: "",
  source: "",
  codec: "",
  hdr: "",
  audio: "",
  minGB: "",
  maxGB: "",
  minSeeders: "",
  exclude: "",
});

function blockedGroups(value: string) {
  return value
    .toLowerCase()
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

export function validProfile(candidate: unknown): candidate is ReleaseProfile {
  if (!candidate || typeof candidate !== "object") return false;
  const p = candidate as ReleaseProfile;
  if (
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 48 ||
    typeof p.exclude !== "string" ||
    p.exclude.length > 256
  )
    return false;
  if (!technical.every((k) => p[k] === "" || choices[k].includes(p[k]))) return false;
  if (
    !limits.every(
      (k) =>
        typeof p[k] === "string" &&
        (p[k] === "" || (/^\d{1,8}(?:\.\d{1,3})?$/.test(p[k]) && Number(p[k]) > 0)),
    )
  )
    return false;
  if (
    !Number.isInteger(Number(p.minSeeders)) ||
    (p.minGB && p.maxGB && Number(p.minGB) > Number(p.maxGB))
  )
    return false;
  return [...technical, ...limits].some((k) => p[k] !== "") || blockedGroups(p.exclude).length > 0;
}

export function loadProfiles(raw: string | null): ReleaseProfile[] {
  try {
    const list: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(list) ? list.filter(validProfile) : [];
  } catch {
    return [];
  }
}

const fileExtension = /\.(?:mkv|mp4|avi|torrent)$/u;
const ancillaryTags = new Set([
  ...Object.values(choices)
    .flat()
    .map((value) => value.toLowerCase()),
  "source",
  "tracker",
  "tgx",
  "rartv",
]);

/** Read only the suffix. A release may end in -GROUP, -[GROUP] or a standalone
 * [GROUP] after technical tags. A tracker may append tags after the extension. */
function excludedGroup(name: string, groups: string[]): boolean {
  if (!groups.length) return false;
  let stem = name.toLowerCase().trimEnd().replace(fileExtension, "");
  let foundGroup = false;
  while (stem.endsWith("]")) {
    const start = stem.lastIndexOf("[");
    if (start < 1) break;
    const tag = stem.slice(start + 1, -1).trim();
    const prefix = stem.slice(0, start);
    if (
      prefix.endsWith("-") ||
      (!foundGroup && /[\s\]]$/u.test(prefix) && !ancillaryTags.has(tag))
    ) {
      if (groups.includes(tag)) return true;
      foundGroup = true;
    }
    stem = prefix.trimEnd().replace(fileExtension, "");
  }
  return groups.some((group) => stem.endsWith("-" + group));
}

export function evaluateProfile(p: ReleaseProfile, release: TorrentRelease) {
  const excluded = excludedGroup(release.name, blockedGroups(p.exclude));
  const details: { key: Criterion; state: "yes" | "no" | "unknown" }[] = [];
  for (const key of technical) {
    const wanted = p[key];
    if (!wanted) continue;
    const value = release[key];
    const ok = value === wanted || (key === "audio" && value?.startsWith(wanted + " "));
    details.push({ key, state: !value || value === "unknown" ? "unknown" : ok ? "yes" : "no" });
  }
  for (const key of limits) {
    const wanted = p[key];
    if (!wanted) continue;
    const actual = key === "minSeeders" ? release.seeders : release.size;
    const limit = Number(wanted) * (key === "minSeeders" ? 1 : 1_000_000_000);
    const ok = actual !== null && (key === "maxGB" ? actual <= limit : actual >= limit);
    details.push({ key, state: actual === null ? "unknown" : ok ? "yes" : "no" });
  }
  return {
    excluded,
    details,
    hits: details.filter((d) => d.state === "yes").length,
    unknown: details.filter((d) => d.state === "unknown").length,
  };
}

/** Stable sort leaves the requested column in control when preference scores tie. */
export function rankByProfile(p: ReleaseProfile | null, rows: readonly TorrentRelease[]) {
  if (!p) return rows;
  return rows
    .map((row) => ({ row, fit: evaluateProfile(p, row) }))
    .filter(({ fit }) => !fit.excluded)
    .sort((a, b) => b.fit.hits - a.fit.hits || b.fit.unknown - a.fit.unknown)
    .map(({ row }) => row);
}
