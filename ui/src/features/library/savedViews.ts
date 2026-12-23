import { useMemo, useSyncExternalStore } from "react";

import { validGroups } from "./filterGroups";
import { COLUMN_SORT, SWITCHABLE_COLUMNS } from "./libraryColumns";
import type { PosterSize } from "./gridGeometry";
import { useLibraryStore } from "./libraryStore";
import type { TitleType, TypeState } from "./libraryStore";

const KEY = "cinevault.library.views.v1";
const UPDATED = "cinevault-library-views-updated";

export interface SavedView {
  id: string;
  name: string;
  type: TitleType;
  text: string;
  pinned: boolean;
  layout: TypeState;
  posterSize: PosterSize;
}

export function viewSearch(view: SavedView) {
  return { type: view.type, q: view.text || undefined, saved: view.id };
}

const sortFields = new Set<string>(Object.values(COLUMN_SORT));
const columns = new Set<string>(SWITCHABLE_COLUMNS);

function valid(value: unknown): value is SavedView {
  if (!value || typeof value !== "object") return false;
  const { id, name, type, text, pinned, layout, posterSize } = value as Partial<SavedView>;
  if (
    typeof id !== "string" ||
    !id ||
    typeof name !== "string" ||
    !name.trim() ||
    typeof text !== "string" ||
    typeof pinned !== "boolean" ||
    (type !== "movies" && type !== "tv") ||
    !layout ||
    !layout.filters ||
    !validGroups(layout.filters.groups ?? []) ||
    (layout.view !== "grid" && layout.view !== "table") ||
    (posterSize !== "s" && posterSize !== "m" && posterSize !== "l") ||
    !Array.isArray(layout.hiddenColumns) ||
    !layout.hiddenColumns.every((id) => columns.has(id)) ||
    !Array.isArray(layout.sort) ||
    !layout.sort.length ||
    !layout.sort.every(
      (key) => key && sortFields.has(key.field) && typeof key.descending === "boolean",
    )
  )
    return false;
  const { stage, drive, quality, problems, copies, fix } = layout.filters;
  return (
    ["all", "new", "scraped", "renamed"].includes(stage) &&
    (drive === null || typeof drive === "string") &&
    ["any", "2160p", "1080p", "720p", "sd"].includes(quality) &&
    ["any", "all", "not-matched", "uncertain", "missing"].includes(problems) &&
    typeof copies === "boolean" &&
    Array.isArray(fix) &&
    fix.every((field) => ["poster", "fanart", "clearlogo", "plot", "title"].includes(field))
  );
}

export function readViews(raw: string | null): SavedView[] {
  if (!raw) return [];
  try {
    const items: unknown = JSON.parse(raw);
    return Array.isArray(items) ? items.filter(valid) : [];
  } catch {
    return [];
  }
}

function snapshot() {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function subscribe(refresh: () => void) {
  const changed = (event: StorageEvent) => {
    if (event.key === KEY || event.key === null) refresh();
  };
  window.addEventListener("storage", changed);
  window.addEventListener(UPDATED, refresh);
  return () => {
    window.removeEventListener("storage", changed);
    window.removeEventListener(UPDATED, refresh);
  };
}

export function useSavedViews() {
  const raw = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => readViews(raw), [raw]);
}

export type SaveIssue = "duplicate" | "storage" | "changed";

export function persistView(
  view: SavedView,
  previous?: SavedView,
  remove = false,
): SaveIssue | null {
  try {
    const current = readViews(window.localStorage.getItem(KEY));
    const index = current.findIndex((entry) => entry.id === view.id);
    if (JSON.stringify(current[index]) !== JSON.stringify(previous)) return "changed";
    if (remove) current.splice(index, 1);
    else {
      if (!valid(view)) return "changed";
      if (
        current.some(
          (entry) =>
            entry.id !== view.id &&
            entry.type === view.type &&
            entry.name.toLowerCase() === view.name.toLowerCase(),
        )
      )
        return "duplicate";
      if (index < 0) current.push(view);
      else current[index] = view;
    }
    window.localStorage.setItem(KEY, JSON.stringify(current));
    window.dispatchEvent(new Event(UPDATED));
    return null;
  } catch {
    return "storage";
  }
}

export function captureView(
  name: string,
  type: TitleType,
  text: string,
  previous?: SavedView,
): SavedView {
  const state = useLibraryStore.getState();
  return {
    id: previous?.id ?? `view-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    type,
    name: name.trim(),
    text,
    layout: state[type],
    posterSize: state.posterSize,
    pinned: previous?.pinned ?? true,
  };
}
