import type { SubtitleResultDto } from "../../bindings";

function basename(text: string) {
  return text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** An edition name is a hint, never evidence that the video was identified.
 * Keep the provider's popularity order when the local evidence is equal. */
export function releaseOrder(filename: string, rows: readonly SubtitleResultDto[]) {
  const stem = basename(filename.replace(/\.[^.]+$/, ""));
  const score = (row: SubtitleResultDto) => {
    const release = basename(row.release.replace(/\.srt$/i, ""));
    return Number(row.matched) * 2 + Number(stem !== "" && release === stem);
  };
  return [...rows].sort((a, b) => score(b) - score(a));
}
