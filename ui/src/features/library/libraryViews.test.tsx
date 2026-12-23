import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useListSelection } from "../../components/useListSelection";
import { validateLibrarySearch } from "../../router";
import { restoreLayout, stubLayout } from "../../test/layout";
import { useDeleteStore } from "../delete/deleteActions";
import { useReloadScope } from "../mediainfo/reloadScope";
import { LibraryPage } from "./LibraryPage";
import { setLibraryBackend } from "./libraryBackend";
import { resetLibraryStore, useLibraryStore } from "./libraryStore";
import { createSyntheticBackend, syntheticRow } from "./syntheticLibrary";
import { cardTitle } from "./titleFacts";
import { useLibraryListing } from "./useLibraryListing";

function renderLibrary() {
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/library",
        validateSearch: validateLibrarySearch,
        component: LibraryPage,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/movies/$movieId",
        component: () => <p>Movie page</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/library"] }),
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}

beforeEach(() => {
  stubLayout();
  window.localStorage.clear();
  resetLibraryStore();
  setLibraryBackend(createSyntheticBackend(181));
});
afterEach(() => {
  restoreLayout();
  setLibraryBackend(null);
});

const tile = async (index: number) => {
  const cell = await waitFor(() => {
    const found = document.querySelector<HTMLElement>(`[data-index="${index}"][data-id]`);
    if (found === null) throw new Error(`no poster ${index}`);
    return found;
  });
  const button = cell.querySelector("button");
  if (button === null) throw new Error("no button");
  return button;
};
const bar = () => screen.queryByRole("toolbar", { name: "Bulk actions" });

describe("large library selections", () => {
  it("keeps the selection ordered when the desktop index has an unknown file size", async () => {
    const backend = createSyntheticBackend(121);
    setLibraryBackend({
      ...backend,
      selectionIndex: async (query) => {
        const { items } = await backend.rows(query, 0, 121);
        return items.map((row, i) => [row.card.id, i === 0 ? null : 2]);
      },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { result } = renderHook(
      () => useLibraryListing({ kind: "movies", filters: [], search: "", sort: [] }),
      {
        wrapper: ({ children }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.totalBytes).toBe(240));
    expect(result.current.error).toBeNull();
    const id = result.current.keys[0] ?? "";
    expect(id).toBe(result.current.rowAt(0)?.card.id);
    expect(result.current.bytesOf(id)).toBe(0);
  });

  it("restores only known IDs without substituting a removed title", () => {
    const keys = ["101", "103", "104"];
    const { result } = renderHook(() => useListSelection({ keys }));
    act(() =>
      result.current.restore({
        selected: new Set(["102", "104"]),
        current: "102",
        anchor: "102",
      }),
    );
    expect([...result.current.selected]).toEqual(["104"]);
    expect(result.current.current).toBe("104");
    expect(result.current.anchor).toBe("104");
  });

  it("never restores a partly resolved range", async () => {
    const backend = createSyntheticBackend(900);
    setLibraryBackend({ ...backend, selectionIndex: () => new Promise(() => {}) });
    const user = userEvent.setup();
    const router = renderLibrary();
    await user.click(await tile(2));
    await user.keyboard("{Control>}a{/Control}{Enter}");
    await screen.findByText("Movie page");
    act(() => router.history.back());
    expect(await tile(2)).toHaveAttribute("aria-pressed", "false");
    expect(bar()).toBeNull();
  }, 20000);

  it("preserves a Shift range across page eviction and abandons pending ranges on filter change", () => {
    const { result, rerender } = renderHook(
      ({ keys, scope }) =>
        useListSelection({ keys, placeholders: { scope, isPending: (id) => id.startsWith("#") } }),
      { initialProps: { keys: ["11", "33", "#2", "#3"], scope: "movies" } },
    );
    act(() => result.current.click("33"));
    act(() => {
      result.current.onKeyDown(new KeyboardEvent("keydown", { key: "End", shiftKey: true }));
    });
    // The second row's page leaves the viewport before the index finishes.
    rerender({ keys: ["11", "#1", "#2", "55"], scope: "movies" });
    rerender({ keys: ["11", "33", "44", "55"], scope: "movies" });
    expect([...result.current.selected]).toEqual(["33", "44", "55"]);
    expect(result.current.current).toBe("55");
    rerender({ keys: ["11", "#1", "#2", "55"], scope: "movies" });
    act(() => result.current.selectAll());
    rerender({ keys: ["11", "66", "77", "88"], scope: "filtered" });
    expect(result.current.count).toBe(0);
  });

  it("reads every page and counts a title with several problems only once", async () => {
    const backend = createSyntheticBackend(700);
    const rows = Array.from({ length: 700 }, (_, i) => syntheticRow(i));
    const requested: number[] = [];
    setLibraryBackend({
      ...backend,
      selectionIndex: async (query) => {
        expect(query.filters[0]?.field).toBe("problems");
        return rows.slice(0, 650).map((row) => [row.card.id, row.total_file_size ?? 0]);
      },
      rows: (query, offset, limit) => {
        const matches = query.filters[0]?.field === "problems" ? rows.slice(0, 650) : rows;
        requested.push(limit);
        return Promise.resolve({
          total: matches.length,
          offset,
          items: matches.slice(offset, offset + limit),
        });
      },
      window: (query, offset, limit) => {
        const matches = query.filters[0]?.field === "problems" ? rows.slice(0, 650) : rows;
        return Promise.resolve({
          total: matches.length,
          offset,
          items: matches.slice(offset, offset + limit).map((row) => row.card),
        });
      },
    });
    useLibraryStore.getState().setFilters("movies", { problems: "all" });
    renderLibrary();
    await tile(0);
    await waitFor(() => expect(useReloadScope.getState().all).toHaveLength(650));
    expect(screen.getByTestId("problems-chip")).toHaveTextContent("Problems 650");
    expect(Math.max(...requested)).toBeLessThanOrEqual(120);
    fireEvent.keyDown(screen.getByTestId("poster-scroll"), { key: "a", ctrlKey: true });
    expect(new Set(useReloadScope.getState().selected)).toEqual(
      new Set(rows.slice(0, 650).map((row) => row.card.id)),
    );
  });

  it.each([
    { view: "grid", offset: 0 },
    { view: "table", offset: 120 },
  ] as const)(
    "blocks $view actions if the selection index disagrees at row $offset",
    async ({ view, offset }) => {
      const backend = createSyntheticBackend(181);
      let finish!: () => void;
      const delayed = new Promise<void>((resolve) => {
        finish = resolve;
      });
      let reordered = true;
      setLibraryBackend({
        ...backend,
        rows: async (query, start, limit) => {
          if (offset > 0 && start === offset) await delayed;
          return backend.rows(query, start, limit);
        },
        selectionIndex: async (query) => {
          if (offset === 0) await delayed;
          const { items } = await backend.rows(query, 0, 181);
          if (reordered) items.splice(offset, 2, ...items.slice(offset, offset + 2).reverse());
          return items.map((row) => [row.card.id, row.total_file_size ?? 0]);
        },
      });
      useLibraryStore.getState().setView("movies", view);
      const router = renderLibrary();
      if (view === "grid") {
        fireEvent.click(await tile(0));
      } else {
        await waitFor(() => expect(useReloadScope.getState().all).toHaveLength(181));
        fireEvent.keyDown(screen.getByRole("grid"), { key: "a", ctrlKey: true });
      }
      expect(bar()).toBeInTheDocument();
      finish();
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "The list changed while it was loading.",
      );
      expect(screen.queryByTestId("poster-scroll")).toBeNull();
      expect(screen.queryByRole("grid")).toBeNull();
      await waitFor(() => expect(bar()).toBeNull());
      await userEvent.setup().keyboard("{Control>}a{/Control}{Delete}{F2}{Enter}");
      expect(useDeleteStore.getState().confirm).toBeNull();
      expect(router.state.location.pathname).toBe("/library");
      expect(useReloadScope.getState()).toMatchObject({ selected: [], all: [] });

      reordered = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(useReloadScope.getState().all).toHaveLength(181));
      expect(screen.queryByRole("alert")).toBeNull();
      expect(bar()).toBeNull();
    },
  );

  it("offers retry instead of a partial list when reading a problem category fails", async () => {
    const backend = createSyntheticBackend(181);
    let fail = true;
    setLibraryBackend({
      ...backend,
      rows: (query, offset, limit) => {
        if (fail && query.filters[0]?.field === "problems")
          return Promise.reject(new Error("Drive unavailable"));
        return backend.rows(query, offset, limit);
      },
    });
    useLibraryStore.getState().setFilters("movies", { problems: "all" });
    renderLibrary();
    expect(await screen.findByRole("alert")).toHaveTextContent("Drive unavailable");
    expect(useReloadScope.getState().all).toEqual([]);
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await tile(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("resolves an early Ctrl+A to every real id before enabling actions", async () => {
    const backend = createSyntheticBackend(400);
    let finish!: () => void;
    const delayed = new Promise<void>((resolve) => {
      finish = resolve;
    });
    setLibraryBackend({
      ...backend,
      rows: async (query, offset, limit) => {
        if (limit > 120) await delayed;
        return backend.rows(query, offset, limit);
      },
    });
    renderLibrary();
    await tile(0);
    fireEvent.keyDown(screen.getByTestId("poster-scroll"), { key: "a", ctrlKey: true });
    expect(useReloadScope.getState().all).toEqual([]);
    expect(useReloadScope.getState().selected).toEqual([]);
    const actions = within(await screen.findByRole("toolbar", { name: "Bulk actions" }));
    expect(actions.getByRole("button", { name: "Artwork" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    finish();
    await waitFor(() => expect(useReloadScope.getState().selected).toHaveLength(400));
    const { selected, all } = useReloadScope.getState();
    expect(selected).toEqual(all);
    expect(selected.every((id) => /^\d+$/.test(id))).toBe(true);
    expect(actions.getByRole("button", { name: "Artwork" })).not.toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});

describe("the poster grid", () => {
  it("restores a table visit and supports Escape after coming back", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    await user.click(await screen.findByRole("button", { name: "Table view" }));
    const table = await screen.findByRole("grid", { name: "Movies table" });
    await waitFor(() => expect(within(table).getAllByRole("row").length).toBeGreaterThan(1));
    table.focus();
    await user.keyboard("{ArrowDown}{Enter}");
    await screen.findByText("Movie page");
    act(() => router.history.back());
    const restored = await screen.findByRole("grid", { name: "Movies table" });
    await waitFor(() => expect(restored).toHaveFocus());
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(bar()).toBeNull());
  }, 20000);

  it("restores selection, keyboard focus and the Shift anchor on Back", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    await user.click(await tile(1));
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}{Enter}");
    await screen.findByText("Movie page");
    act(() => router.history.back());
    const grid = await screen.findByTestId("poster-scroll");
    await waitFor(() => expect(grid).toHaveFocus());
    expect(grid).toHaveAttribute("aria-activedescendant", "poster-2");
    expect(await tile(1)).toHaveAttribute("aria-pressed", "true");
    expect(await tile(2)).toHaveAttribute("aria-pressed", "true");
    await user.keyboard("{Shift>}{ArrowRight}{/Shift}");
    expect(within(bar() as HTMLElement).getByText("3 selected")).toBeInTheDocument();
  }, 15000);

  it("does not restore a past selection into a fresh library visit", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    await user.click(await tile(2));
    await user.keyboard("{Enter}");
    await screen.findByText("Movie page");
    await act(async () => {
      await router.navigate({ to: "/library" });
    });
    expect(await tile(2)).toHaveAttribute("aria-pressed", "false");
    expect(bar()).toBeNull();
  });

  it("selects on click, adds with Ctrl, extends with Shift and selects all with Ctrl+A", async () => {
    const user = userEvent.setup();
    renderLibrary();
    await user.click(await tile(1));
    expect(await within(bar() as HTMLElement).findByText("1 selected")).toBeInTheDocument();
    await user.keyboard("{Control>}");
    await user.click(await tile(3));
    await user.keyboard("{/Control}");
    expect(within(bar() as HTMLElement).getByText("2 selected")).toBeInTheDocument();
    await user.keyboard("{Shift>}");
    await user.click(await tile(6));
    await user.keyboard("{/Shift}");
    // The Shift range runs from the anchor (poster 3) to poster 6.
    expect(within(bar() as HTMLElement).getByText("4 selected")).toBeInTheDocument();
    (await tile(0)).closest<HTMLElement>("[role='group']")?.focus();
    await user.keyboard("{Control>}a{/Control}");
    expect(await within(bar() as HTMLElement).findByText("181 selected")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(bar()).toBeNull());
  });

  it("marks a selected poster and opens a title on double-click", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    const first = await tile(2);
    await user.click(first);
    expect(first).toHaveAttribute("aria-pressed", "true");
    await user.dblClick(first);
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/movies\/\d+/));
    expect(await screen.findByText("Movie page")).toBeInTheDocument();
  });

  it("opens the current title with Enter after moving with the arrow keys", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    await user.click(await tile(0));
    await user.keyboard("{ArrowRight}{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/movies\/\d+/));
  });

  it("shows the right-click menu of the selection, with counts, on a poster", async () => {
    const user = userEvent.setup();
    renderLibrary();
    await user.click(await tile(0));
    await user.keyboard("{Shift>}");
    await user.click(await tile(3));
    await user.keyboard("{/Shift}");
    await user.pointer({ target: await tile(2), keys: "[MouseRight]" });
    expect(await screen.findByRole("menuitem", { name: /^Rename 4 titles/ })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /^Scrape 4 titles/ })).toBeInTheDocument();
  });

  it("selects only the poster that is right-clicked when it is not selected", async () => {
    const user = userEvent.setup();
    renderLibrary();
    await user.click(await tile(0));
    await user.pointer({ target: await tile(5), keys: "[MouseRight]" });
    await screen.findByRole("menuitem", { name: /^Rename/ });
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeInTheDocument();
    expect(await tile(5)).toHaveAttribute("aria-pressed", "true");
    expect(await tile(0)).toHaveAttribute("aria-pressed", "false");
  });
});

describe("the table", () => {
  async function toTable() {
    const user = userEvent.setup();
    renderLibrary();
    await user.click(await screen.findByRole("button", { name: "Table view" }));
    await screen.findByRole("grid", { name: "Movies table" });
    return user;
  }
  const rowAt = (index: number) =>
    waitFor(() => {
      const found = document.querySelector<HTMLElement>(`[role="row"][data-index="${index}"]`);
      if (found === null) throw new Error(`no row ${index}`);
      return found;
    });

  it("shows Title, Year, Quality, Size, Drive and folder, Rating and Runtime, with the Stage column after the checkbox", async () => {
    await toTable();
    const grid = screen.getByRole("grid", { name: "Movies table" });
    const headers = within(grid)
      .getAllByRole("columnheader")
      .map((header) => header.getAttribute("aria-label"));
    expect(headers).toEqual([
      "Select",
      "Stage",
      "Title",
      "Year",
      "Quality",
      "Size",
      "Drive and folder",
      "Rating",
      "Runtime",
    ]);
  });

  it("removes the Stage column from the Columns menu and remembers it", async () => {
    const user = await toTable();
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Stage" }));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        within(screen.getByRole("grid", { name: "Movies table" })).queryByRole("columnheader", {
          name: "Stage",
        }),
      ).not.toBeInTheDocument(),
    );
    expect(useLibraryStore.getState().movies.hiddenColumns).toContain("stage");
  });

  it("selects rows with click, Ctrl, Shift and Ctrl+A, and opens one on double-click", async () => {
    const user = await toTable();
    await user.click(await rowAt(1));
    expect(await within(bar() as HTMLElement).findByText("1 selected")).toBeInTheDocument();
    await user.keyboard("{Control>}");
    await user.click(await rowAt(4));
    await user.keyboard("{/Control}");
    expect(within(bar() as HTMLElement).getByText("2 selected")).toBeInTheDocument();
    await user.keyboard("{Shift>}");
    await user.click(await rowAt(7));
    await user.keyboard("{/Shift}");
    expect(within(bar() as HTMLElement).getByText("4 selected")).toBeInTheDocument();
    screen.getByRole("grid", { name: "Movies table" }).focus();
    await user.keyboard("{Control>}a{/Control}");
    expect(await within(bar() as HTMLElement).findByText("181 selected")).toBeInTheDocument();
  });

  it("opens a title on double-click", async () => {
    const user = await toTable();
    await user.dblClick(await rowAt(2));
    expect(await screen.findByText("Movie page")).toBeInTheDocument();
  });

  it("sorts by a header and keeps the sort when the view switches back to the grid", async () => {
    const user = await toTable();
    await user.click(within(screen.getByRole("grid")).getByRole("button", { name: /Year/ }));
    expect(useLibraryStore.getState().movies.sort).toEqual([{ field: "year", descending: false }]);
    await user.click(screen.getByRole("button", { name: "Grid view" }));
    expect(await screen.findByRole("button", { name: "Year, oldest first" })).toBeInTheDocument();
  });

  it("keeps the selection when the view switches", async () => {
    const user = await toTable();
    await user.click(await rowAt(1));
    await within(bar() as HTMLElement).findByText("1 selected");
    await user.click(screen.getByRole("button", { name: "Grid view" }));
    expect(within(bar() as HTMLElement).getByText("1 selected")).toBeInTheDocument();
    fireEvent.keyDown(document.body, { key: "Escape" });
  });
});

describe("the title of a card", () => {
  it("uses the original title only when asked and when there is one", () => {
    const card = {
      ...syntheticRow(0).card,
      original_title: "千と千尋の神隠し",
      title: "Spirited Away",
    };
    expect(cardTitle(card, false)).toBe("Spirited Away");
    expect(cardTitle(card, true)).toBe("千と千尋の神隠し");
    expect(cardTitle({ ...card, original_title: "" }, true)).toBe("Spirited Away");
  });

  it("reads the parsed title of an unmatched card and falls back to the file name", () => {
    const card = syntheticRow(0).card;
    expect(cardTitle({ ...card, unmatched: true, title: "The Batman" })).toBe("The Batman");
    expect(
      cardTitle({ ...card, unmatched: true, title: " ", file_name: "the.batman.2022.mkv" }),
    ).toBe("the.batman.2022");
  });
});

describe("saved views", () => {
  it("restores a pinned movie search and table without changing the TV layout", async () => {
    const user = userEvent.setup();
    const router = renderLibrary();
    await tile(0);
    await act(async () => {
      await router.navigate({ to: "/library", search: { type: "movies", q: "year:2020" } });
    });
    const store = useLibraryStore.getState();
    act(() => {
      store.setView("movies", "table");
      store.setSort("movies", [
        { field: "runtime", descending: true },
        { field: "year", descending: false },
      ]);
      store.setColumnHidden("movies", "year", true);
      store.setFilters("movies", { stage: "new", fix: ["poster"] });
      store.setPosterSize("l");
    });
    const original = useLibraryStore.getState().movies;
    await user.click(screen.getByRole("button", { name: "Saved views" }));
    await user.type(screen.getByRole("textbox", { name: "View name" }), "Catch up");
    await user.click(screen.getByRole("button", { name: "Save view" }));
    expect(screen.getByRole("button", { name: "Unpin Catch up from sidebar" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    act(() => {
      resetLibraryStore();
      store.setFilters("tv", { quality: "720p" });
    });
    await act(async () => {
      await router.navigate({ to: "/library", search: { type: "tv" } });
    });
    await user.click(screen.getByRole("button", { name: "Saved views" }));
    await user.click(screen.getByRole("link", { name: /Catch up/ }));
    await waitFor(() => expect(useLibraryStore.getState().movies).toEqual(original));
    expect(useLibraryStore.getState().tv.filters.quality).toBe("720p");
    expect(useLibraryStore.getState().posterSize).toBe("l");
    await waitFor(() =>
      expect(router.state.location.search).toEqual({ type: "movies", q: "year:2020" }),
    );
  }, 15000);
});

describe("the library filter editor", () => {
  it("combines alternative years with a negated path, keeps Cancel local and clears the result", async () => {
    const user = userEvent.setup();
    renderLibrary();
    await tile(0);
    const edit = () => user.click(screen.getByRole("button", { name: "Advanced filters" }));
    await edit();
    const at = (controls: HTMLElement[], index: number) => {
      const control = controls[index];
      if (!control) throw new Error(`Missing condition control ${index}`);
      return control;
    };
    const condition = async (i: number, field: string, value: string) => {
      const fields = await screen.findAllByRole("combobox", { name: "Filter field" });
      await user.selectOptions(at(fields, i), field);
      const inputs = screen.getAllByLabelText("Filter value");
      fireEvent.change(at(inputs, i), { target: { value } });
    };
    expect(screen.getByRole("button", { name: "Apply" })).toBeDisabled();
    await condition(0, "year", "1995");
    await user.click(screen.getByRole("button", { name: "Add alternative" }));
    await condition(1, "year", "1998");
    await user.click(screen.getByRole("button", { name: "Add group" }));
    await condition(2, "path", "unavailable");
    await user.click(at(screen.getAllByRole("button", { name: "Not" }), 2));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    const groups = useLibraryStore.getState().movies.filters.groups;
    expect(groups).toMatchObject([
      [{ number: 1995 }, { number: 1998 }],
      [{ negated: true, values: ["unavailable"] }],
    ]);
    await edit();
    await user.click(at(screen.getAllByRole("button", { name: "Remove condition" }), 0));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(useLibraryStore.getState().movies.filters.groups).toEqual(groups);
    await edit();
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(useLibraryStore.getState().movies.filters.groups).toEqual([]);
  }, 20000);
});

describe("library health review", () => {
  it("leaves the current view alone until an issue is chosen, then lists only those titles", async () => {
    const user = userEvent.setup();
    renderLibrary();
    await tile(0);
    const open = () => user.click(screen.getByRole("button", { name: "Library health" }));
    act(() => useLibraryStore.getState().setFilters("movies", { quality: "1080p" }));
    await open();
    await within(screen.getByRole("dialog")).findByRole(
      "button",
      { name: /Missing subtitles \d+/ },
      { timeout: 10000 },
    );
    await user.keyboard("{Escape}");
    expect(useLibraryStore.getState().movies.filters.quality).toBe("1080p");
    await open();
    const expected = Array.from({ length: 181 }, (_, i) => syntheticRow(i)).filter(
      (row) => row.subtitle_streams === 0 && row.subtitle_files === 0,
    ).length;
    await user.click(await screen.findByRole("button", { name: "Missing subtitles " + expected }));
    expect(useLibraryStore.getState().movies.filters).toMatchObject({
      quality: "any",
      groups: [[{ id: "missing_subtitles" }]],
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  }, 20000);
  it("retries a failed health review without treating unavailable data as zero", async () => {
    let fail = true;
    const backend = createSyntheticBackend(181);
    setLibraryBackend({
      ...backend,
      window: async (q, offset, limit) => {
        if (fail && q.groups?.[0]?.[0]?.id === "missing_subtitles") throw new Error("busy");
        return backend.window(q, offset, limit);
      },
    });
    const user = userEvent.setup();
    renderLibrary();
    await tile(0);
    await user.click(screen.getByRole("button", { name: "Library health" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Some checks failed");
    fail = false;
    await user.click(screen.getByRole("button", { name: "Refresh" }));
    expect(
      await within(screen.getByRole("dialog")).findByRole(
        "button",
        { name: /No poster \d+/ },
        { timeout: 10000 },
      ),
    ).toBeVisible();
  }, 20000);
});
