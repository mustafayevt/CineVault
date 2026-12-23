/** Custom formatting lives in each token, so changing the insertion defaults
 * never changes a saved template. Keep the short alias for legacy GB sizes. */
const formatted = /^\$\{(movie|episode)\.videoFilesize;filesize\((auto|GB|GiB|MB|MiB),([0-3])\)\}$/;
const display = /(\$?)\{FileSize:(auto|GB|GiB|MB|MiB):([0-3])\}/g;

export function sizeLabel(source: string, root?: string): string | null {
  const match = formatted.exec(source);
  return match && (root === undefined || root === match[1])
    ? `{FileSize:${match[2]}:${match[3]}}`
    : null;
}

export function expandSize(text: string, root: string): string {
  return text.replace(display, (whole, dollar: string, unit: string, places: string) =>
    dollar ? whole : `\${${root}.videoFilesize;filesize(${unit},${places})}`,
  );
}

export function invalidSize(text: string): boolean {
  return /(?<!\$)\{FileSize:/.test(text.replace(display, ""));
}

/** Same sample sizes as cv-app's built-in naming examples. */
export function sampleSize(source: string, episode: boolean): string | null {
  const match = formatted.exec(source);
  if (source !== "${filesize}" && !match) return null;
  const bytes = episode ? 805306368 : 21474836480;
  const requested = match?.[2] ?? "GB";
  const unit = requested === "auto" ? (bytes >= 1e9 ? "GB" : "MB") : requested;
  const divisor = unit === "GiB" ? 2 ** 30 : unit === "MiB" ? 2 ** 20 : unit === "MB" ? 1e6 : 1e9;
  return `${(bytes / divisor).toFixed(Number(match?.[3] ?? 2))} ${unit}`;
}
