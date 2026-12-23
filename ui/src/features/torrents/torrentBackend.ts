import { t } from "../../i18n/catalog";
import { Channel } from "@tauri-apps/api/core";

import { commands } from "../../bindings";
import { isServer, transport } from "../../lib/transport";
import type {
  IndexerDto,
  IndexerManagerAccessDto,
  IndexerServiceStatusDto,
  OwnJackettDto,
  ProviderEvent,
  TorrentCommandError,
  TorrentEpisodeDto,
  TorrentFeedItemDto,
  TorrentFeedLookupDto,
  TorrentFeedLookupRequestDto,
  TorrentFeedRowDto,
  TorrentFeedSourceDto,
  TorrentFeedStartDto,
  TorrentLandingDto,
  TorrentLandingTitleDto,
  TorrentReleaseDto,
  TorrentSearchStartDto,
  TorrentSeasonDto,
  TorrentSourceStatusDto,
  TorrentTitleDetailsDto,
  TorrentTitleHitDto,
  TorrentTitleStartDto,
  TorznabTestDto,
  WishAddDto,
  WishCheckDto,
  WishCriteriaDto,
  WishEntryDto,
  WishHeldDto,
  WishMatchDto,
  WishScopeDto,
} from "../../bindings";
import { channelTransport } from "../workspaces/channelTransport";
import type { ProviderSearchTransport } from "../workspaces/providerEvents";
import { createSyntheticTorrentBackend } from "./syntheticTorrents";
import type { TitleKind } from "./torrentsSearch";

export type TitleHit = TorrentTitleHitDto;
export type TitleDetails = TorrentTitleDetailsDto;
export type SeasonInfo = TorrentSeasonDto;
export type EpisodeInfo = TorrentEpisodeDto;
export type TorrentRelease = TorrentReleaseDto;
export type SourceStatus = TorrentSourceStatusDto;
export type TorznabTest = TorznabTestDto;
export type SearchStart = TorrentSearchStartDto;
export type IndexerServiceStatus = IndexerServiceStatusDto;
export type IndexerInfo = IndexerDto;
export type IndexerManagerAccess = IndexerManagerAccessDto;
/** A Jackett the person runs themselves. */
export type OwnJackett = OwnJackettDto;
export type Landing = TorrentLandingDto;
export type LandingTitle = TorrentLandingTitleDto;
/** A release of the "Latest releases" feed with what its name says. */
export type FeedRow = TorrentFeedRowDto;
/** What a feed source sends: a row, or (last) where it stands. */
export type FeedItem = TorrentFeedItemDto;
export type FeedSource = TorrentFeedSourceDto;
export type FeedStart = TorrentFeedStartDto;
export type FeedLookup = TorrentFeedLookupDto;
export type FeedLookupRequest = TorrentFeedLookupRequestDto;
/** An entry of the Wishlist with its matches. */
export type WishEntry = WishEntryDto;
export type WishMatch = WishMatchDto;
export type WishCriteria = WishCriteriaDto;
export type WishScope = WishScopeDto;
/** The copy the library holds of a title and scope. */
export type WishHeld = WishHeldDto;
export type WishAdd = WishAddDto;
export type WishCheck = WishCheckDto;
/** What the user can set a match to. */
export type WishMatchState = "sent" | "dismissed" | "seen";
/** Which releases the feed lists. */
export type FeedKind = "all" | "movies" | "tv";

/** A request for the feed: the first page (or the recent rows kept), the next page, or anew. */
export interface FeedRequest {
  searchId: string;
  kind: FeedKind;
  more: boolean;
  refresh: boolean;
  generation: string | null;
}

/** One source of a release search, with the reason it is skipped, if it is. */
export type SourceInfo = TorrentSearchStartDto["sources"][number];

/** A refusal from the backend: `message` is ready to show, `code` says why. */
export class TorrentRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "TorrentRequestError";
    this.code = code;
  }
}

/** What a release search is for. */
export interface ReleaseSearchTarget {
  kind: TitleKind;
  tmdbId: number;
  /** For a show: none searches the whole show. */
  season?: number;
  /** For a show: the episode of `season`. */
  episode?: number;
}

/** Where the Torrent search page gets its titles, releases and settings. */
export interface TorrentBackend {
  /** False when nothing searches here (a plain browser), so the page says so. */
  readonly available: boolean;
  /** The streaming title search: movies and shows, best match first. */
  titleTransport: (
    onStart?: (start: TorrentTitleStartDto) => void,
  ) => ProviderSearchTransport<TitleHit>;
  details: (kind: TitleKind, tmdbId: number) => Promise<TitleDetails>;
  seasons: (tmdbId: number) => Promise<SeasonInfo[]>;
  episodes: (tmdbId: number, season: number) => Promise<EpisodeInfo[]>;
  /** The library strips of the landing: upgrades available and the newest titles. */
  landing: () => Promise<Landing>;
  /**
   * The streaming release search of a confirmed title and scope. `params` of the request are the
   * target; `onStart` receives every source with the reason it is skipped, if it is.
   */
  releaseTransport: (
    onStart?: (start: SearchStart) => void,
  ) => ProviderSearchTransport<TorrentRelease>;
  /**
   * Reads the "Latest releases" feed: the rows stream to `onEvent` as each source answers, one
   * provider per source; the promise is the start reply (every source's state, the rows kept).
   */
  latest: (
    request: FeedRequest,
    onEvent: (event: ProviderEvent<FeedItem>) => void,
  ) => Promise<FeedStart>;
  /** Stops a feed request. */
  cancelLatest: (searchId: string) => void;
  /** Looks one feed title up on TMDB (once; the backend keeps the answer). */
  feedLookup: (request: FeedLookupRequest) => Promise<FeedLookup>;
  /** A browser can request a handoff but cannot confirm that a client accepted it. */
  browserHandoff?: boolean;
  /** Hands a magnet link to the system's torrent app. */
  openMagnet: (magnet: string) => Promise<void>;
  /** Downloads a `.torrent` file and opens it. */
  openTorrentFile: (url: string, name: string) => Promise<void>;
  /** Opens a release's page on its source's site in the browser (`http` and `https` only). */
  openPage: (url: string) => Promise<void>;
  sourcesStatus: () => Promise<SourceStatus[]>;
  setSource: (id: string, on: boolean) => Promise<SourceStatus[]>;
  /** `apiKey` null tests with the saved key. */
  testTorznab: (url: string, apiKey: string | null) => Promise<TorznabTest>;
  /** `apiKey` null keeps the saved key, an empty text removes it. An empty address removes all. */
  setTorznab: (url: string, apiKey: string | null) => Promise<SourceStatus[]>;
  /**
   * Looks for a Jackett the person runs themselves (the saved instance's address, then
   * 127.0.0.1:9117), never CineVault's own service; `null` when none answers.
   */
  detectJackett: () => Promise<OwnJackett | null>;
  /** How the managed indexer service stands. */
  indexerStatus: () => Promise<IndexerServiceStatus>;
  /** Switches the indexer service on and makes sure it is downloaded and running. */
  installIndexer: () => Promise<IndexerServiceStatus>;
  /** Installs the newest release of the indexer service. */
  updateIndexer: () => Promise<IndexerServiceStatus>;
  /** Checks the indexers now. */
  checkSources: () => Promise<void>;
  /** Opens the service's own page and returns the admin password. */
  openIndexerManager: () => Promise<IndexerManagerAccess>;
  /** The indexers of the service with their health. */
  indexers: () => Promise<IndexerInfo[]>;
  /** Switches one indexer on or off for good. */
  setIndexer: (id: string, on: boolean) => Promise<IndexerInfo[]>;
  /** Every entry of the Wishlist, the newest first, with its matches. */
  wishlist: () => Promise<WishEntry[]>;
  /** Adds a title, or replaces the criteria of the entry with this title and scope. */
  wishlistAdd: (request: WishAdd) => Promise<number>;
  wishlistUpdate: (id: number, scope: WishScope, criteria: WishCriteria) => Promise<void>;
  wishlistRemove: (id: number) => Promise<void>;
  /** The copy the library holds of a title and scope, or `null`; reads only the library. */
  wishlistHeld: (kind: TitleKind, tmdbId: number, scope: WishScope) => Promise<WishHeld | null>;
  /** Makes a done entry active again; only a copy that arrives from now on makes it done. */
  wishlistKeepLooking: (id: number) => Promise<void>;
  /** Checks the entries that are due, or (`dueOnly` false) every entry that is not done. */
  wishlistCheck: (dueOnly: boolean) => Promise<WishCheck>;
  wishlistMatchState: (id: number, key: string, state: WishMatchState) => Promise<void>;
  /** Marks every new match seen. */
  wishlistSeen: () => Promise<number>;
  /** How many matches have not been looked at yet. */
  wishlistNewCount: () => Promise<number>;
}

type Result<T> = { status: "ok"; data: T } | { status: "error"; error: TorrentCommandError };

function unwrap<T>(result: Result<T>): T {
  if (result.status === "error") {
    throw new TorrentRequestError(result.error.code, result.error.message);
  }
  return result.data;
}

/** The title search of the desktop app: `query` is the typed text. */
function titleStreamTransport(
  onStart?: (start: TorrentTitleStartDto) => void,
): ProviderSearchTransport<TitleHit> {
  return channelTransport<TitleHit>(async (request, channel) => {
    const start = unwrap(
      await commands.torrentTitleSearch(
        { searchId: request.searchId, query: request.query },
        channel as Channel<ProviderEvent<TorrentTitleHitDto>>,
      ),
    );
    onStart?.(start);
  });
}

/** The release search of the desktop app. */
function releaseStreamTransport(
  onStart?: (start: SearchStart) => void,
): ProviderSearchTransport<TorrentRelease> {
  return channelTransport<TorrentRelease>(async (request, channel) => {
    const params = request.params ?? {};
    // `attempt` only restarts the search ("Search again"); the backend does not read it.
    const season = typeof params.season === "number" ? params.season : null;
    const episode = typeof params.episode === "number" ? params.episode : null;
    const answer = await commands.torrentReleaseSearch(
      {
        searchId: request.searchId,
        kind: params.kind === "show" ? "show" : "movie",
        tmdbId: Number(params.tmdbId),
        season,
        episode,
      },
      channel as Channel<ProviderEvent<TorrentReleaseDto>>,
    );
    onStart?.(unwrap(answer));
  });
}

/** The feed of the desktop app (and of the browser server, whose transport carries Channels). */
async function latestOverChannel(
  request: FeedRequest,
  onEvent: (event: ProviderEvent<FeedItem>) => void,
): Promise<FeedStart> {
  const channel = new Channel<ProviderEvent<TorrentFeedItemDto>>();
  channel.onmessage = onEvent;
  return unwrap(await commands.torrentLatest(request, channel));
}

/** The backend of the desktop app: the sources and TMDB live in the Rust service. */
const tauriTorrentBackend: TorrentBackend = {
  available: true,
  titleTransport: titleStreamTransport,
  details: async (kind, tmdbId) => unwrap(await commands.torrentTitleDetails(kind, tmdbId)),
  seasons: async (tmdbId) => unwrap(await commands.torrentTitleSeasons(tmdbId)),
  episodes: async (tmdbId, season) => unwrap(await commands.torrentTitleEpisodes(tmdbId, season)),
  landing: async () => unwrap(await commands.torrentLanding()),
  releaseTransport: releaseStreamTransport,
  latest: latestOverChannel,
  cancelLatest: (searchId) => void commands.cancelSearch(searchId),
  feedLookup: async (request) => unwrap(await commands.torrentFeedLookup(request)),
  openMagnet: async (magnet) => void unwrap(await commands.torrentOpenMagnet(magnet)),
  openTorrentFile: async (url, name) =>
    void unwrap(await commands.torrentOpenTorrentFile(url, name)),
  openPage: async (url) => void unwrap(await commands.torrentOpenPage(url)),
  sourcesStatus: async () => unwrap(await commands.torrentSourcesStatus()),
  setSource: async (id, on) => unwrap(await commands.torrentSetSource(id, on)),
  testTorznab: async (url, apiKey) => unwrap(await commands.torrentTestTorznab(url, apiKey)),
  setTorznab: async (url, apiKey) => unwrap(await commands.torrentSetTorznab(url, apiKey)),
  detectJackett: async () => unwrap(await commands.torrentDetectJackett()),
  indexerStatus: async () => unwrap(await commands.torrentIndexerServiceStatus()),
  installIndexer: async () => unwrap(await commands.torrentInstallIndexerService()),
  updateIndexer: async () => unwrap(await commands.torrentUpdateIndexerService()),
  checkSources: async () => void unwrap(await commands.torrentCheckSources()),
  openIndexerManager: async () => unwrap(await commands.torrentOpenIndexerManager()),
  indexers: async () => unwrap(await commands.torrentIndexers()),
  setIndexer: async (id, on) => unwrap(await commands.torrentSetIndexer(id, on)),
  wishlist: async () => unwrap(await commands.torrentWishlist()),
  wishlistAdd: async (request) => unwrap(await commands.torrentWishlistAdd(request)),
  wishlistUpdate: async (id, scope, criteria) =>
    void unwrap(await commands.torrentWishlistUpdate(id, scope, criteria)),
  wishlistRemove: async (id) => void unwrap(await commands.torrentWishlistRemove(id)),
  wishlistHeld: async (kind, tmdbId, scope) =>
    unwrap(await commands.torrentWishlistHeld(kind, tmdbId, scope)),
  wishlistKeepLooking: async (id) => void unwrap(await commands.torrentWishlistKeepLooking(id)),
  wishlistCheck: async (dueOnly) => unwrap(await commands.torrentWishlistCheck(dueOnly)),
  wishlistMatchState: async (id, key, state) =>
    void unwrap(await commands.torrentWishlistMatchState(id, key, state)),
  wishlistSeen: async () => unwrap(await commands.torrentWishlistSeen()),
  wishlistNewCount: async () => unwrap(await commands.torrentWishlistNewCount()),
};

/** Only open user-selected links of the expected type. Reject credentials and ambiguous magnets. */
export function openBrowserLink(value: string, kind: "magnet" | "web") {
  let valid: boolean;
  try {
    const url = new URL(value);
    if (kind === "magnet") {
      const entries = Array.from(url.searchParams);
      const targets = entries
        .filter(([k, v]) => k.toLowerCase() === "xt" && /^urn:btih:/i.test(v))
        .map(([, v]) => v);
      valid =
        /^magnet:\?/i.test(value) &&
        !url.hash &&
        new TextEncoder().encode(value).length <= 8192 &&
        entries.every(([key]) => /^(?:xt|dn|tr(?:\.\d+)?|xl|ws)$/i.test(key)) &&
        targets.length === 1 &&
        /^urn:btih:(?:[0-9a-f]{40}|[a-z2-7]{32})$/i.test(targets[0] ?? "");
    } else {
      valid =
        /^https?:\/\/[^/]/i.test(value) &&
        !value.includes("\\") &&
        !url.username &&
        !url.password &&
        !!url.hostname;
    }
  } catch {
    valid = false;
  }
  if (!valid || /[\s\p{Cc}]/u.test(value)) {
    throw new TorrentRequestError("invalid_magnet", t("torrents.toast.invalidMagnet"));
  }
  window.open(value, "_blank", "noopener,noreferrer");
}

/** A browser asks the user's system to open links. It cannot acknowledge receipt. */
const browserTorrentBackend: TorrentBackend = {
  ...tauriTorrentBackend,
  browserHandoff: true,
  openMagnet: async (magnet) => openBrowserLink(magnet, "magnet"),
  openTorrentFile: async (url) => openBrowserLink(url, "web"),
  openPage: async (url) => openBrowserLink(url, "web"),
  openIndexerManager: async () => {
    throw new Error("The indexer manager runs on the server; open its address there.");
  },
};

let override: TorrentBackend | null = null;
let fallback: TorrentBackend | null = null;

/** Replaces the backend; pass `null` to go back to the default. Used by tests. */
export function setTorrentBackend(backend: TorrentBackend | null): void {
  override = backend;
}

export function currentTorrentBackend(): TorrentBackend {
  if (override !== null) return override;
  if (transport() === "desktop") return tauriTorrentBackend;
  if (isServer()) return browserTorrentBackend;
  // A plain browser has no sources: it uses fixtures so the page can be developed.
  fallback ??= createSyntheticTorrentBackend();
  return fallback;
}
