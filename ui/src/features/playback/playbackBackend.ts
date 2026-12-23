import { create } from "zustand";

import { t } from "../../i18n/catalog";
import { commands } from "../../bindings";
import { isServer, transport } from "../../lib/transport";
import type { PlayOutcomeDto } from "../../bindings";

/** What pressing Play did: the player that started and how many parts it was given. */
export type PlayOutcome = PlayOutcomeDto;

/** A refusal from the backend: `message` is ready to show, `code` says why (`file_missing`, ...). */
export class PlaybackError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "PlaybackError";
    this.code = code;
  }
}

/** Where the Play action goes: the desktop app starts the external player. */
export interface PlaybackBackend {
  /**
   * Plays a movie or an episode in the external player the settings name. Stacked parts are
   * queued in order and a disc plays as its folder.
   */
  play: (id: string) => Promise<PlayOutcome>;
}

const tauriPlaybackBackend: PlaybackBackend = {
  play: async (id) => {
    const result = await commands.playItem(id);
    if (result.status === "error") {
      throw new PlaybackError(result.error.code, result.error.message);
    }
    return result.data;
  },
};

/** Recorded stream information, never native track indexes or file paths. */
export interface PartFormat {
  mime: string;
  video: string;
  codecId: string;
  audio: string[];
  subtitles: number;
}

export interface Playlist {
  base: string;
  title: string;
  parts: number;
  formats?: PartFormat[];
}

export const useBrowserPlayback = create<{ playlist: Playlist | null }>(() => ({ playlist: null }));

/** Only the server knows the part order and whether the files are still reachable. */
const browserPlaybackBackend: PlaybackBackend = {
  play: async (id) => {
    const base = `/api/media/${encodeURIComponent(id)}`;
    const response = await fetch(base);
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent("cinevault:signed-out"));
    }
    if (response.status === 404) {
      throw new PlaybackError("file_missing", t("detail.play.missing"));
    }
    if (!response.ok) throw new PlaybackError("unavailable", t("detail.play.unavailable"));
    const { title, parts, formats } = (await response.json()) as Omit<Playlist, "base">;
    useBrowserPlayback.setState({ playlist: { base, title, parts, formats } });
    return { player: "browser", parts, opened: parts };
  },
};

let override: PlaybackBackend | null = null;

/** Replaces the backend; pass `null` to go back to the default. Used by tests. */
export function setPlaybackBackend(backend: PlaybackBackend | null): void {
  override = backend;
}

export function currentPlaybackBackend(): PlaybackBackend {
  if (override !== null) return override;
  if (transport() === "desktop") return tauriPlaybackBackend;
  return isServer()
    ? browserPlaybackBackend
    : { play: () => Promise.resolve({ player: "system", parts: 1, opened: 1 }) };
}
