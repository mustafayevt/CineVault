import type { ProviderSearchTransport } from "../workspaces/providerEvents";
import type { IndexerInfo, SearchStart, TorrentBackend, TorrentRelease } from "./torrentBackend";

const KEY = "cinevault.torrents.contacts.v1";
const MAX_SOURCES = 512;

function valid(id: unknown, at: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[a-zA-Z0-9_.:-]{1,128}$/.test(id) &&
    typeof at === "number" &&
    Number.isSafeInteger(at) &&
    at > 0 &&
    at <= 8.64e15
  );
}

/** Local observations only. Never store search terms, release links or error messages. */
export function sourceContacts(): Map<string, number> {
  const contacts = new Map<string, number>();
  try {
    const data: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(data)) {
      for (const pair of data.slice(0, MAX_SOURCES)) {
        if (Array.isArray(pair) && valid(pair[0], pair[1])) contacts.set(pair[0], pair[1]);
      }
    }
  } catch {
    // Storage may be unavailable in a private window.
  }
  return contacts;
}

function remember(entries: Iterable<readonly [string, number | null]>) {
  const contacts = sourceContacts();
  let changed = false;
  for (const [id, at] of entries) {
    if (at !== null && valid(id, at) && at > (contacts.get(id) ?? 0)) {
      contacts.set(id, at);
      changed = true;
    }
  }
  if (changed) {
    try {
      const recent = [...contacts].sort((a, b) => b[1] - a[1]).slice(0, MAX_SOURCES);
      window.localStorage.setItem(KEY, JSON.stringify(recent));
    } catch {
      // Keep the current observation available even without persistent storage.
    }
  }
  return contacts;
}

export function indexerContacts(rows: readonly IndexerInfo[]) {
  return remember(
    rows
      .filter((row) => row.state === "working" && !row.userOff)
      .map((row) => [`indexer:${row.id}`, row.checkedAt] as const),
  );
}

/** A completed provider response counts even when it contains no releases. A stream's
 * global Done event can follow cancellation or an error, so is never used as evidence. */
export function observedReleaseTransport(
  backend: TorrentBackend,
  onStart: (start: SearchStart) => void,
): ProviderSearchTransport<TorrentRelease> {
  let current: string | null = null;
  let stream: ProviderSearchTransport<TorrentRelease> | undefined;
  return {
    start(request, emit) {
      current = request.searchId;
      stream = backend.releaseTransport((start) => {
        if (current === request.searchId) onStart(start);
      });
      stream.start(request, (event) => {
        if (current !== request.searchId) return;
        if (event.kind === "results") remember([[event.provider, Date.now()]]);
        emit(event);
      });
    },
    retry(id, source) {
      if (current === id) stream?.retry(id, source);
    },
    cancel(id) {
      if (current !== id) return;
      current = null;
      stream?.cancel(id);
    },
  };
}
