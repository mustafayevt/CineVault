import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";

import { t } from "../../i18n/catalog";
import { currentLibraryBackend } from "./libraryBackend";
import type { LibraryQuery, LibraryRow, LibraryRowsWindow } from "./libraryBackend";
import { cardTitle, problemOf } from "./titleFacts";

/** Rows fetched per request while scrolling. */
const PAGE_SIZE = 120;
/** Rows per request when reading every id and size of a listing (the backend caps a window at 500). */
const INDEX_CHUNK = 500;
const PARALLEL = 4;

/** An inclusive range of row indexes on screen. */
export interface IndexRange {
  start: number;
  end: number;
}

/** What an action needs to know about a title the list has shown. */
export interface SeenTitle {
  title: string;
  folder: string;
  filesMissing: boolean;
  /** The copies in the movie's group, kept or not. */
  copies: number;
}

/** What a view needs of the titles it lists. */
export interface Listing {
  /** How many titles match; 0 until the first answer. */
  total: number;
  /** True until the first answer. */
  loading: boolean;
  error: Error | null;
  /** The row at `index`, or `undefined` while its page is loading. */
  rowAt: (index: number) => LibraryRow | undefined;
  /**
   * The id of every title in display order, the keys of the selection. A title whose page has not
   * arrived and whose id is not known yet has a placeholder key until the selection resolves.
   */
  keys: readonly string[];
  /** Tell the listing which rows are on screen, so it loads their pages. */
  setRange: (range: IndexRange) => void;
  /** Changes whenever a page or the id list arrives, so a view can rebuild what it derived. */
  version: string;
  /** The facts of every title that has been on screen, so a selection that scrolled away is known. */
  seen: ReadonlyMap<string, SeenTitle>;
  /** Bytes of one title's files, once known. */
  bytesOf: (id: string) => number | undefined;
  /** Bytes of every listed title; null until every size is known. */
  totalBytes: number | null;
}

/** The pages (0-based) that cover `range`, plus one ahead and one behind. */
function pagesFor(range: IndexRange, total: number): number[] {
  if (total <= 0) return [];
  const last = Math.floor((total - 1) / PAGE_SIZE);
  const first = Math.max(0, Math.floor(range.start / PAGE_SIZE) - 1);
  const through = Math.min(last, Math.floor(Math.max(range.end, 0) / PAGE_SIZE) + 1);
  const pages: number[] = [];
  for (let page = first; page <= through; page += 1) pages.push(page);
  return pages;
}

const bytesInRow = (row: LibraryRow): number => row.total_file_size ?? row.file_size ?? 0;

function pageQuery(query: LibraryQuery, page: number) {
  return {
    queryKey: ["library", "rows", query, page] as const,
    queryFn: () => currentLibraryBackend().rows(query, page * PAGE_SIZE, PAGE_SIZE),
    staleTime: Infinity,
    // Pages far from the viewport are dropped after a minute, which bounds memory.
    gcTime: 60_000,
  };
}

/** The rows and index are separate reads. Even with the same total, titles can change places. */
function pageChanged(page: LibraryRowsWindow | undefined, offset: number, ids: readonly string[]) {
  if (!page) return false;
  return (
    page.offset !== offset ||
    page.total !== ids.length ||
    page.items.length !== Math.min(PAGE_SIZE, ids.length - offset) ||
    page.items.some((row, i) => row.card.id !== ids[offset + i])
  );
}

/** Every id and size of a listing, read in chunks; the rows are dropped as they arrive. */
async function readIndex(query: LibraryQuery, total: number) {
  const backend = currentLibraryBackend();
  if (backend.selectionIndex) {
    const entries = await backend.selectionIndex(query);
    const ids = entries.map(([id]) => id);
    if (ids.length !== total || new Set(ids).size !== total)
      throw new Error(t("library.list.changed"));
    return { ids, bytes: entries.map(([, bytes]) => bytes ?? 0) };
  }
  const offsets: number[] = [];
  for (let offset = 0; offset < total; offset += INDEX_CHUNK) offsets.push(offset);
  const chunks: { id: string; bytes: number }[][] = [];
  for (let first = 0; first < offsets.length; first += PARALLEL) {
    const batch = offsets.slice(first, first + PARALLEL);
    const results = await Promise.all(
      batch.map(async (offset) => {
        const window = await backend.rows(query, offset, Math.min(INDEX_CHUNK, total - offset));
        if (window.total !== total) throw new Error(t("library.list.changed"));
        return window.items.map((row) => ({ id: row.card.id, bytes: bytesInRow(row) }));
      }),
    );
    chunks.push(...results);
  }
  const all = chunks.flat();
  if (all.length !== total || new Set(all.map((entry) => entry.id)).size !== total) {
    throw new Error(t("library.list.changed"));
  }
  return { ids: all.map((entry) => entry.id), bytes: all.map((entry) => entry.bytes) };
}

/**
 * The titles of a query as a random-access list. Each page of rows is a query-cache
 * entry, so scrolling back is instant; page 0 carries the total, and only the pages around the
 * range on screen are fetched after it. A background read of every id and size (small, and
 * dropped row by row) lets Ctrl+A, Shift ranges and the selection bar's size work on a library
 * the scroll has not reached.
 */
export function useLibraryListing(query: LibraryQuery): Listing {
  const [range, setRange] = useState<IndexRange>({ start: 0, end: 0 });

  const head = useQuery(pageQuery(query, 0));
  const total = head.data?.total ?? 0;
  const pages = pagesFor(range, total).filter((page) => page !== 0);
  const rest = useQueries({ queries: pages.map((page) => pageQuery(query, page)) });

  const needsIndex = total > PAGE_SIZE;
  const index = useQuery({
    queryKey: ["library", "index", query, total] as const,
    queryFn: () => readIndex(query, total),
    enabled: needsIndex,
    staleTime: Infinity,
    gcTime: 60_000,
  });

  const headItems = head.data?.items;
  const pageItems = rest.map((result) => result.data?.items);
  const rowAt = (i: number): LibraryRow | undefined => {
    const page = Math.floor(i / PAGE_SIZE);
    const items = page === 0 ? headItems : pageItems[pages.indexOf(page)];
    return items?.[i % PAGE_SIZE];
  };

  const indexIds = needsIndex ? index.data?.ids : undefined;
  const changed =
    indexIds !== undefined &&
    (pageChanged(head.data, 0, indexIds) ||
      pages.some((page, i) => pageChanged(rest[i]?.data, page * PAGE_SIZE, indexIds)));
  // The keys change when a page or the id list arrives, not on every render.
  const arrivals = [
    head.dataUpdatedAt,
    index.dataUpdatedAt,
    head.status,
    index.status,
    ...rest.map((r, i) => `${pages[i]}:${r.status}:${r.dataUpdatedAt}`),
  ].join();
  const keys = useMemo(
    () => {
      // Discard pending ranges before they can resolve against a different ordering.
      if (changed) return [];
      if (indexIds !== undefined) return indexIds;
      return Array.from({ length: total }, (_, i) => rowAt(i)?.card.id ?? `#${i}`);
    },
    // `rowAt` reads the pages whose arrival times are listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [changed, indexIds, total, arrivals, headItems],
  );

  const bytes = useMemo(() => {
    const map = new Map<string, number>();
    if (!needsIndex) {
      for (const row of headItems ?? []) map.set(row.card.id, bytesInRow(row));
    } else if (index.data !== undefined) {
      const sizes = index.data.bytes;
      index.data.ids.forEach((id, i) => map.set(id, sizes[i] ?? 0));
    }
    return map;
  }, [needsIndex, headItems, index.data]);

  const complete = !needsIndex || index.data !== undefined;
  const totalBytes = useMemo(() => {
    if (!complete) return null;
    let sum = 0;
    for (const value of bytes.values()) sum += value;
    return sum;
  }, [bytes, complete]);

  const [seen] = useState(() => new Map<string, SeenTitle>());
  useEffect(() => {
    const visit = (row: LibraryRow) =>
      seen.set(row.card.id, {
        title: cardTitle(row.card),
        folder: row.path,
        filesMissing: problemOf(row.card) === "missing",
        copies: row.card.copies_total,
      });
    for (const row of headItems ?? []) visit(row);
    for (const items of pageItems) for (const row of items ?? []) visit(row);
  });

  const moveRange = useCallback(
    (next: IndexRange) =>
      setRange((previous) =>
        previous.start === next.start && previous.end === next.end ? previous : next,
      ),
    [],
  );

  const failed =
    head.error ?? rest.find((r) => r.error !== null)?.error ?? (needsIndex ? index.error : null);
  return {
    total,
    loading: head.isPending,
    error: failed ?? (changed ? new Error(t("library.list.changed")) : null),
    rowAt,
    keys,
    version: arrivals,
    seen,
    setRange: moveRange,
    bytesOf: (id) => bytes.get(id),
    totalBytes,
  };
}
