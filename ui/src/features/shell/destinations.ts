import type { MessageKey } from "../../i18n/catalog";

/** The sidebar's destinations. */
export type Destination =
  "library" | "gaps" | "scrape" | "rename" | "drives" | "torrents" | "activity" | "settings";

/** The sidebar and title bar use the same name for each workspace. */
export const destinationLabel: Record<Destination, MessageKey> = {
  library: "shell.page.library",
  torrents: "shell.page.torrents",
  drives: "shell.page.drives",
  scrape: "shell.page.scrape",
  rename: "shell.page.rename",
  gaps: "gaps.title",
  activity: "activity.nav",
  settings: "shell.page.settings",
};

/** Which destination a page belongs to; title and picker pages belong to the Library. */
export function destinationOf(pathname: string): Destination | null {
  const under = (base: string) => pathname === base || pathname.startsWith(`${base}/`);
  if (under("/library") || under("/movies") || under("/tv") || under("/collections"))
    return "library";
  if (under("/artwork")) return "library";
  if (under("/scrape")) return "scrape";
  if (under("/rename")) return "rename";
  if (under("/gaps")) return "gaps";
  if (under("/drives")) return "drives";
  if (under("/torrents")) return "torrents";
  if (under("/activity") || under("/history")) return "activity";
  if (under("/settings") || under("/release-notes") || under("/network-share")) return "settings";
  return null;
}
