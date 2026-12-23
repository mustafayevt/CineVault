import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ruleFor } from "./filterGroups";
import { captureView, persistView, readViews } from "./savedViews";
import { resetLibraryStore, useLibraryStore } from "./libraryStore";

beforeEach(() => {
  window.localStorage.clear();
  resetLibraryStore();
});
afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

it("validates local views and ignores damaged entries", () => {
  const view = captureView("  Small  ", "tv", "rating:8..");
  expect(view.name).toBe("Small");
  expect(
    readViews(
      JSON.stringify([null, { ...view, layout: {} }, { ...view, posterSize: "xxl" }, view]),
    ),
  ).toEqual([view]);
  expect(readViews("{")).toEqual([]);
});

it("updates existing views, avoids conflicting changes from other tabs, and unpins and removes independently", () => {
  const view = captureView("Night", "tv", "year:2001");
  expect(persistView(view)).toBeNull();
  expect(persistView(captureView("night", "tv", ""))).toBe("duplicate");
  expect(persistView(captureView("Night", "movies", ""))).toBeNull();
  useLibraryStore.getState().setView("tv", "table");
  const changed = captureView(view.name, "tv", "year:2020", view);
  expect(persistView(changed, view)).toBeNull();
  expect(persistView(view, view, true)).toBe("changed");
  const unpinned = { ...changed, pinned: false };
  expect(persistView(unpinned, changed)).toBeNull();
  expect(persistView(unpinned, unpinned, true)).toBeNull();
  expect(persistView(view)).toBeNull();
});

it("reports refused writes and preserves the original", () => {
  const view = captureView("Travel", "movies", "");
  expect(persistView(view)).toBeNull();
  const failure = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Full");
  });
  expect(persistView(view, view, true)).toBe("storage");
  failure.mockRestore();
  expect(persistView(view, view, true)).toBeNull();
});

it("round-trips combined filters and keeps earlier views without rules readable", () => {
  const groups = [
    [
      { ...ruleFor("year"), number: 2001 },
      { ...ruleFor("cast"), values: ["Lee"], negated: true },
    ],
  ];
  useLibraryStore.getState().setFilters("movies", { groups });
  const view = captureView("Rules", "movies", "rating:8..");
  const legacy = {
    ...view,
    layout: { ...view.layout, filters: { ...view.layout.filters, groups: undefined } },
  };
  const damaged = {
    ...view,
    layout: { ...view.layout, filters: { ...view.layout.filters, groups: [[null]] } },
  };
  const loaded = readViews(JSON.stringify([damaged, view, legacy]));
  expect(loaded).toHaveLength(2);
  expect(loaded[0]?.layout.filters.groups).toEqual(groups);
  expect(loaded[1]?.layout.filters.groups).toBeUndefined();
});
