import { useQueryClient } from "@tanstack/react-query";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";

import type { ListSelection, SelectionSnapshot } from "../../components/useListSelection";
import type { TitleType } from "./libraryStore";
import type { Listing } from "./useLibraryListing";

interface Bookmark {
  entry: string;
  query: string;
  selection: SelectionSnapshot<string>;
  focused: boolean;
}

const pending = (key: string) => key.startsWith("#");
const list = () =>
  document.querySelector<HTMLElement>(".cv-poster-grid, [data-library-table] [role=grid]");

/**
 * The shell restores its own scroll position, but virtualized lists scroll independently.
 * Keep only the last visit of each kind in memory, for that exact history entry and query.
 * The grid and table already scroll the current ID into view when its index changes.
 */
export function useLibraryReturn(
  type: TitleType,
  query: string,
  listing: Listing,
  selection: ListSelection<string>,
) {
  const router = useRouter();
  const client = useQueryClient();
  const entry = useRouterState({ select: (state) => state.location.state.__TSR_key });
  const [bookmark] = useState(() => client.getQueryData<Bookmark>(["library-return", type]));
  const consumed = useRef(false);
  const { selected, current, anchor, restore } = selection;

  useLayoutEffect(
    () =>
      router.history.subscribe(() => {
        if (!entry) return;
        const key = ["library-return", type];
        if (
          listing.error ||
          listing.loading ||
          current === null ||
          pending(current) ||
          [...selected].some(pending)
        ) {
          client.removeQueries({ queryKey: key, exact: true });
          return;
        }
        client.setQueryData<Bookmark>(key, {
          entry,
          query,
          selection: { selected, current, anchor },
          focused: document.activeElement === list(),
        });
      }),
    [router, client, entry, query, type, listing.error, listing.loading, current, selected, anchor],
  );

  useLayoutEffect(() => {
    if (!bookmark || consumed.current) return;
    // Do not supersede a user's new selection while the index is loading.
    if (
      bookmark.entry !== entry ||
      bookmark.query !== query ||
      listing.error ||
      current !== null ||
      selected.size
    ) {
      consumed.current = true;
      return;
    }
    if (listing.loading || listing.keys.some(pending)) return;
    consumed.current = true;
    restore(bookmark.selection);
    if (bookmark.focused && document.activeElement === document.body)
      list()?.focus({ preventScroll: true });
  }, [
    bookmark,
    entry,
    query,
    listing.error,
    listing.loading,
    listing.keys,
    current,
    selected,
    restore,
  ]);
}
