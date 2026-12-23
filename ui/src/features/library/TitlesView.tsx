import { hashKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "../../components/Button";
import { useListSelection } from "../../components/useListSelection";
import { WorkspaceEmpty, WorkspaceError } from "../../components/Workspace";
import { t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { clearReloadScope, publishReloadScope } from "../mediainfo/reloadScope";
import { usePreferredSource } from "../ratings/preference";
import { parseQuery } from "../search/queryParser";
import { isTextField } from "../delete/deleteKeys";
import { useListingWithoutHidden } from "../delete/hiddenTitles";
import { LibraryFilterRow } from "./LibraryFilterRow";
import { LibrarySelectionBar } from "./LibrarySelectionBar";
import { LibraryTable } from "./LibraryTable";
import { currentLibraryBackend } from "./libraryBackend";
import { filterChips, fixFacets, problemChips, titleQuery, useLibraryStore } from "./libraryStore";
import type { TitleType } from "./libraryStore";
import { PosterGrid } from "./PosterGrid";
import { TitleContextMenu } from "./TitleContextMenu";
import { useLibraryActions } from "./useLibraryActions";
import type { TitleTarget } from "./useLibraryActions";
import type { PaneFit } from "./usePaneFit";
import { useLibraryReturn } from "./useLibraryReturn";
import { useLibraryListing } from "./useLibraryListing";

interface TitlesViewProps {
  type: TitleType;
  /** The typed search of the title bar (`?q=`). */
  text: string;
  onClearText: () => void;
  /** How much room the pane has: the table shows fewer columns on a tablet or a phone. */
  fit?: PaneFit;
}

const isPending = (key: string) => key.startsWith("#");

/**
 * The movies or TV shows of the Library: the filter row, the grid or the table over one listing,
 * the floating selection bar and the right-click menu, all on one selection. Filters, sort and
 * selection are kept when the view switches (spec library-browsing "Grid and table views").
 */
export function TitlesView({ type, text, onClearText, fit = "wide" }: TitlesViewProps) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const format = useFormat();
  const kind = type === "movies" ? "movies" : "shows";
  const state = useLibraryStore((store) => store[type]);
  const { setFilters, clearFilters, setSort, setColumnHidden } = useLibraryStore.getState();
  const ratingSource = usePreferredSource();

  const typed = useMemo(() => parseQuery(text), [text]);
  const baseChips = useMemo(
    () => [...filterChips(state.filters), ...typed.chips],
    [state.filters, typed.chips],
  );
  // The Needs fixing choices are catalogue chips of the same query, so they combine with every
  // other filter, the search and "All problems".
  const facets = useMemo(() => fixFacets(state.filters.fix), [state.filters.fix]);
  const groups = state.filters.groups;
  const query = useMemo(
    () => ({
      ...titleQuery(type, state.sort, baseChips, typed.text, ratingSource, facets),
      ...(groups?.length ? { groups } : {}),
    }),
    [type, state.sort, baseChips, typed.text, ratingSource, facets, groups],
  );
  // The same titles without the Needs fixing choices: what the menu counts its entries in.
  const countsQuery = useMemo(
    () => ({
      ...titleQuery(type, state.sort, baseChips, typed.text, ratingSource),
      ...(groups?.length ? { groups } : {}),
    }),
    [type, state.sort, baseChips, typed.text, ratingSource, groups],
  );
  const single = useMemo(() => {
    const chips = problemChips(state.filters.problems);
    return chips.length ? { ...query, filters: [...query.filters, ...chips] } : query;
  }, [query, state.filters.problems]);

  const listing = useListingWithoutHidden(useLibraryListing(single));
  const keys = listing.keys;

  const open = useCallback(
    (id: string) => {
      if (isPending(id)) return;
      if (type === "movies") void navigate({ to: "/movies/$movieId", params: { movieId: id } });
      else void navigate({ to: "/tv/$showId", params: { showId: id } });
    },
    [type, navigate],
  );
  // The grid steps by rows, so the selection needs to know how many posters fit in one.
  const [gridColumns, setGridColumns] = useState(1);
  const selection = useListSelection({
    keys,
    placeholders: { scope: hashKey([single, listing.total]), isPending },
    onOpen: open,
    columns: state.view === "grid" ? gridColumns : 1,
  });

  useLibraryReturn(type, hashKey([single]), listing, selection);

  // Keep a pending Ctrl+A or Shift range intact, but never pass a slot or a partial
  // selection to a command, including the toolbar's independent Reload media info.
  const selected = useMemo(() => [...selection.selected], [selection.selected]);
  const failed = listing.error !== null;
  const waiting = failed || selected.some(isPending);
  const targets = useMemo<TitleTarget[]>(
    () =>
      waiting
        ? []
        : selected.map((id) => {
            const known = listing.seen.get(id);
            return {
              id,
              kind: type === "movies" ? "movie" : "show",
              title: known?.title ?? "",
              folder: known?.folder ?? "",
              filesMissing: known?.filesMissing ?? false,
              copies: known?.copies ?? 0,
            };
          }),
    [waiting, selected, listing.seen, type],
  );
  const actions = useLibraryActions(targets, waiting);

  // The toolbar's Reload media info button acts on the selection, or on this whole list.
  useEffect(() => {
    publishReloadScope({
      type,
      selected: waiting ? [] : selected,
      all: failed || keys.some(isPending) ? [] : keys,
    });
  }, [type, waiting, selected, keys, failed]);
  useEffect(() => clearReloadScope, []);

  const fixing = state.filters.fix.length > 0;
  const filtered =
    !!groups?.length ||
    baseChips.length > 0 ||
    typed.text !== "" ||
    state.filters.problems !== "any" ||
    fixing;
  const everything = useQuery({
    queryKey: ["library", "size-total", kind] as const,
    queryFn: () => currentLibraryBackend().sizeTotal?.(kind) ?? Promise.resolve(null),
    staleTime: 30_000,
    enabled: !filtered,
  });
  const totalBytes = filtered ? listing.totalBytes : (everything.data?.counted_bytes ?? null);
  const noun = t(type === "movies" ? "library.footer.movies" : "library.footer.shows", {
    count: listing.total,
  });
  const footer = listing.loading
    ? ""
    : totalBytes === null
      ? noun
      : `${noun} · ${format.size(totalBytes)}`;

  const selectedBytes = useMemo(() => {
    let sum = 0;
    for (const id of selection.selected) {
      const bytes = listing.bytesOf(id);
      if (bytes === undefined) return undefined;
      sum += bytes;
    }
    return format.size(sum);
  }, [selection.selected, listing, format]);

  /** F2 and Delete on the list; Enter, arrows, Ctrl+A and Esc are the selection's. */
  const onKey = useCallback(
    (event: KeyboardEvent | React.KeyboardEvent): boolean => {
      if (selection.count === 0 || isTextField(event.target)) return false;
      const act = (id: "rename" | "delete") => {
        const action = actions[id];
        if (action.disabledReason === undefined) action.onSelect();
        return true;
      };
      if (event.key === "F2") return act("rename");
      if (event.key === "Delete") return act("delete");
      return false;
    },
    [selection.count, actions],
  );

  const empty: ReactNode = fixing ? (
    <div data-testid="nothing-to-fix">
      <WorkspaceEmpty
        inline
        heading={t("library.fix.emptyTitle")}
        description={t("library.fix.emptyBody")}
      >
        <Button variant="default" onClick={() => setFilters(type, { fix: [] })}>
          {t("library.fix.emptyReset")}
        </Button>
      </WorkspaceEmpty>
    </div>
  ) : filtered ? (
    <WorkspaceEmpty
      inline
      heading={t("library.filtered.title")}
      description={t("library.filtered.body")}
    >
      <Button
        variant="default"
        onClick={() => {
          clearFilters(type);
          onClearText();
        }}
      >
        {t("library.filtered.reset")}
      </Button>
    </WorkspaceEmpty>
  ) : (
    <WorkspaceEmpty inline heading={t("library.empty.title")} description={t("library.empty.body")}>
      <Button variant="default" onClick={() => void navigate({ to: "/settings" })}>
        {t("library.empty.action")}
      </Button>
    </WorkspaceEmpty>
  );

  const menu = <TitleContextMenu actions={actions} />;
  // The bar covers the last row: leave its height (44 plus the 18px gap and 12px air) under it.
  const bottomRoom = selection.count > 0 ? 74 : 16;

  return (
    <>
      <LibraryFilterRow
        kind={kind}
        filters={state.filters}
        countsQuery={countsQuery}
        onChange={(change) => setFilters(type, change)}
        text={text}
        onClearText={onClearText}
        footer={footer}
      />
      {listing.error !== null ? (
        <WorkspaceError
          message={t("library.list.failed", { reason: listing.error.message })}
          retry={t("library.list.retry")}
          onRetry={() => void client.invalidateQueries({ queryKey: ["library"] })}
        />
      ) : state.view === "grid" ? (
        <PosterGrid
          type={type}
          listing={listing}
          selection={selection}
          menu={menu}
          bottomRoom={bottomRoom}
          empty={empty}
          onKey={onKey}
          onColumns={setGridColumns}
          fit={fit}
        />
      ) : (
        <LibraryTable
          type={type}
          listing={listing}
          selection={selection}
          menu={menu}
          bottomRoom={bottomRoom}
          empty={empty}
          sort={state.sort}
          onSort={(sort) => setSort(type, sort)}
          hiddenColumns={state.hiddenColumns}
          onColumn={(column, shown) => setColumnHidden(type, column, !shown)}
          onKey={onKey}
          fit={fit}
        />
      )}
      <LibrarySelectionBar
        actions={actions}
        count={failed ? 0 : selection.count}
        size={selectedBytes}
        onClear={selection.clear}
        promoteRemove={state.filters.problems === "missing"}
      />
    </>
  );
}
