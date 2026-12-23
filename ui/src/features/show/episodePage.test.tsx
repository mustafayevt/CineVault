import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { restoreLayout, stubLayout } from "../../test/layout";
import { EpisodeEditPage } from "../edit/EditDetailsPage";
import { SeasonEditPage } from "../edit/SeasonEditPage";
import { setEditBackend } from "../edit/editBackend";
import type { EditBackend } from "../edit/editBackend";
import { createSyntheticEditBackend } from "../edit/syntheticEdit";
import { useNotificationStore } from "../notifications/notificationStore";
import { useToastStore } from "../toasts/toastStore";
import { createSyntheticTvBackend } from "../tv/syntheticTv";
import { setTvBackend } from "../tv/tvBackend";
import { EpisodePage } from "./EpisodePanel";

const target = { kind: "episode", id: "100" } as const;
const path = "/tv/1/episode/100";

function open(edit: EditBackend, url = path + "/edit", tv = createSyntheticTvBackend(edit)) {
  setEditBackend(edit);
  setTvBackend({
    ...tv,
    episode: async (id) => ({ ...(await tv.episode(id)), multi_episode: true }),
  });
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/tv/$showId/season/$seasonNumber/edit",
        component: SeasonEditPage,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tv/$showId/episode/$episodeId",
        component: EpisodePage,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tv/$showId/episode/$episodeId/edit",
        component: EpisodeEditPage,
      }),
      createRoute({
        getParentRoute: () => root,
        path: "/tv/$showId",
        component: () => <p>Show page</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => stubLayout());
afterEach(() => {
  restoreLayout();
  setTvBackend(null);
  setEditBackend(null);
  useToastStore.setState({ toasts: [], history: [] });
  useNotificationStore.getState().clear();
});

function change(name: string, value: string) {
  fireEvent.change(screen.getByRole("textbox", { name }), { target: { value } });
}

function save() {
  fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
}

describe("episode batches", () => {
  it("saves only edited rows together and restores the entire batch with one Undo", async () => {
    const backend = createSyntheticEditBackend();
    const saveEpisodes = vi.fn(backend.saveEpisodes);
    const first = { ...target, id: "101" };
    const second = { ...target, id: "102" };
    await backend.setFieldLock(first, "title", true);
    const before = await Promise.all([backend.load(first), backend.load(second)]);
    open({ ...backend, saveEpisodes }, "/tv/1/season/1/edit");
    const titles = await screen.findAllByRole("textbox", { name: "Title" });
    const plots = screen.getAllByRole("textbox", { name: "Plot" });
    if (!titles[0] || !titles[1]) throw new Error("Expected two episode titles");
    fireEvent.change(titles[0], { target: { value: "Renamed" } });
    if (!plots[1]) throw new Error("Expected a second plot");
    fireEvent.change(plots[1], { target: { value: "A corrected plot." } });
    fireEvent.change(titles[1], { target: { value: "" } });
    save();
    expect(screen.getByText(/title cannot be empty/)).toBeVisible();
    expect(saveEpisodes).not.toHaveBeenCalled();
    fireEvent.change(titles[1], { target: { value: "Half Loop" } });
    save();
    await screen.findByText("Show page");
    expect(saveEpisodes).toHaveBeenCalledTimes(1);
    expect(saveEpisodes.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({ id: "101", protect: ["title"] }),
      expect.objectContaining({ id: "102", protect: ["plot"] }),
    ]);
    await act(async () => {
      await useToastStore.getState().undoLatest();
    });
    expect(await Promise.all([backend.load(first), backend.load(second)])).toEqual(before);
  });
  it("retains both drafts when the database refuses a batch", async () => {
    const backend = createSyntheticEditBackend();
    open(
      {
        ...backend,
        saveEpisodes: async () => {
          throw new Error("Locked database");
        },
      },
      "/tv/1/season/1/edit",
    );
    const titles = await screen.findAllByRole("textbox", { name: "Title" });
    if (!titles[0] || !titles[1]) throw new Error("Expected two episode titles");
    fireEvent.change(titles[0], { target: { value: "First" } });
    fireEvent.change(titles[1], { target: { value: "Second" } });
    save();
    expect(await screen.findByRole("alert")).toHaveTextContent("Locked database");
    expect(titles[0]).toHaveValue("First");
    expect(titles[1]).toHaveValue("Second");
  });
});

describe("individual episodes", () => {
  it("displays the episode's own saved tags on its standalone page", async () => {
    const backend = createSyntheticEditBackend();
    await backend.saveEpisode({
      id: target.id,
      changes: [{ key: "tags", lock: "tags", value: { type: "list", values: ["Cast interview"] } }],
      protect: ["tags"],
      unprotect: [],
    });
    open(backend, path);
    const tags = await screen.findByRole("region", { name: "Tags" });
    expect(tags).toHaveTextContent("Cast interview");
    expect(tags).not.toHaveTextContent("Workplace");
  });

  it("saves dates, ratings, crew and artwork with the corresponding scrape keys", async () => {
    const backend = createSyntheticEditBackend();
    const saveEpisode = vi.fn(backend.saveEpisode);
    open({ ...backend, saveEpisode });
    await screen.findByRole("textbox", { name: "First aired" });
    change("First aired", "2024-02-29");
    change("Name of crew member 1", "Renamed director");
    change("Thumb", "https://example.com/thumb.jpg");
    fireEvent.change(screen.getByRole("spinbutton", { name: "tmdb rating" }), {
      target: { value: "8.9" },
    });
    save();
    await screen.findByTestId("episode-panel");
    expect(screen.getByText("Renamed director")).toBeVisible();
    expect(screen.getByRole("list", { name: "Ratings" })).toHaveTextContent("8.9");
    expect(saveEpisode.mock.calls[0]?.[0].protect.sort()).toEqual([
      "crew",
      "rating",
      "release_date",
      "thumb",
    ]);
  });
  it("lets an owner remove protection when the value already matches, and undo the unlock", async () => {
    const backend = createSyntheticEditBackend();
    await backend.setFieldLock(target, "title", true);
    open(backend);
    fireEvent.click(await screen.findByRole("button", { name: "Compare with provider" }));
    fireEvent.click(await screen.findByRole("button", { name: "Use provider Title" }));
    save();
    await screen.findByTestId("episode-panel");
    expect((await backend.load(target)).locked_fields).toEqual([]);
    await act(async () => {
      await useToastStore.getState().undoLatest();
    });
    expect((await backend.load(target)).locked_fields).toEqual(["title"]);
  });

  it("protects a manual change after a provider reset and reports NFO failures separately", async () => {
    const backend = createSyntheticEditBackend();
    await backend.setFieldLock(target, "title", true);
    const saveEpisode = vi.fn<EditBackend["saveEpisode"]>(async (edit) => {
      const report = await backend.saveEpisode(edit);
      return { ...report, saved: { ...report.saved, nfo_problem: "NFO drive unavailable" } };
    });
    open({ ...backend, saveEpisode });
    fireEvent.click(await screen.findByRole("button", { name: "Compare with provider" }));
    fireEvent.click(await screen.findByRole("button", { name: "Use provider Title" }));
    change("Title", "My title");
    fireEvent.keyDown(window, { key: "s", ctrlKey: true });
    await screen.findByRole("heading", { name: "My title" });
    expect(saveEpisode).toHaveBeenCalledWith(
      expect.objectContaining({ protect: ["title"], unprotect: [] }),
    );
    expect(useNotificationStore.getState().items[0]).toMatchObject({
      detail: "NFO drive unavailable",
      severity: "warning",
    });
    useNotificationStore.getState().clear();
    await act(async () => {
      await useToastStore.getState().undoLatest();
    });
    expect(useNotificationStore.getState().items[0]).toMatchObject({
      detail: "NFO drive unavailable",
      severity: "warning",
    });
  });
  it("opens a shared-file episode, shows its NFO and navigates to its neighbour", async () => {
    open(createSyntheticEditBackend(), path);
    expect(await screen.findByRole("heading", { name: "Behind the Scenes" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Severance/ })).toHaveAttribute("href", "/tv/1");
    expect(screen.getByRole("link", { name: "Edit details" })).toHaveAttribute(
      "href",
      path + "/edit",
    );
    expect(screen.getByText(/shares a video/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Play" })).toHaveClass("bg-gold", "h-(--h-btn)");
    expect(screen.getByRole("button", { name: "Show NFO" })).toHaveClass("min-h-(--h-btn-sm)");
    fireEvent.click(screen.getByRole("button", { name: "Show NFO" }));
    expect(await screen.findByText(/<episodedetails>/)).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: /Next episode/ }));
    expect(await screen.findByRole("heading", { name: "Good News About Hell" })).toBeVisible();
    expect(screen.getByRole("link", { name: /Previous episode/ })).toHaveAttribute("href", path);
  });

  it.each(["", "/edit"])("rejects a mismatched show and episode %s", async (suffix) => {
    const backend = createSyntheticEditBackend();
    const load = vi.fn(backend.load);
    open({ ...backend, load }, "/tv/2/episode/100" + suffix, createSyntheticTvBackend());
    expect(await screen.findByRole("alert")).toHaveTextContent(/does not belong/);
    expect(load).not.toHaveBeenCalled();
    expect(screen.queryByText("Edit details")).toBeNull();
  });

  it("protects a correction and undoes only the new lock and selected episode", async () => {
    const backend = createSyntheticEditBackend();
    const saveEpisode = vi.fn(backend.saveEpisode);
    await backend.setFieldLock(target, "plot", true);
    const original = await backend.load(target);
    const sibling = { ...target, id: "101" };
    const other = await backend.load(sibling);
    open({ ...backend, saveEpisode });
    await screen.findByRole("textbox", { name: "Title" });
    expect(screen.getByText(/shares a video/)).toBeVisible();
    expect(screen.getByText("Ratings")).toBeVisible();
    expect(screen.getByText("Cast and crew")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Thumb" })).toBeVisible();
    change("First aired", "2025-02-29");
    change("Plot", "A new plot.");
    save();
    expect(saveEpisode).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revert First aired" }));
    expect(screen.getByRole("textbox", { name: "Plot" })).toHaveValue("A new plot.");
    change("Title", "Special edition");
    save();
    await screen.findByTestId("episode-panel");
    expect(saveEpisode).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { name: "Special edition" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show NFO" }));
    expect(await screen.findByText(/<title>Special edition<\/title>/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Scrape episode" }));
    await waitFor(() =>
      expect(useToastStore.getState().toasts.at(-1)?.message).toMatch(/Locked fields kept/),
    );
    expect((await backend.load(target)).locked_fields.sort()).toEqual(["plot", "title"]);
    expect(await backend.load(sibling)).toEqual(other);
    await act(async () => {
      await useToastStore.getState().undoLatest();
    });
    expect(await backend.load(target)).toEqual(original);
    expect(await backend.load(sibling)).toEqual(other);
  });

  it("compares without writing and restores one provider field and its protection on Undo", async () => {
    const backend = createSyntheticEditBackend();
    await backend.setFieldLock(target, "plot", true);
    await backend.setFieldLock(target, "title", true);
    const original = await backend.load(target);
    const previewEpisode = vi.fn(async () => [
      {
        key: "plot",
        value: { type: "text" as const, value: "Provider description." },
        lock: "plot",
      },
      { key: "title", value: { type: "text" as const, value: "" }, lock: "title" },
    ]);
    open({ ...backend, previewEpisode });
    fireEvent.click(await screen.findByRole("button", { name: "Compare with provider" }));
    expect(await screen.findByText("Provider description.")).toBeVisible();
    expect(screen.getByText(/Unavailable.*Title/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Use provider Title" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Use provider Plot" }));
    expect(screen.getByRole("textbox", { name: "Plot" })).toHaveValue("Provider description.");
    expect(await backend.load(target)).toEqual(original);
    save();
    await screen.findByTestId("episode-panel");
    expect((await backend.load(target)).locked_fields).toEqual(["title"]);
    await act(async () => {
      await useToastStore.getState().undoLatest();
    });
    expect((await backend.load(target)).locked_fields.sort()).toEqual(["plot", "title"]);
    expect((await backend.load(target)).fields).toEqual(original.fields);
  });

  it("retains the draft after provider and library errors", async () => {
    const backend = createSyntheticEditBackend();
    open({
      ...backend,
      previewEpisode: async () => {
        throw new Error("No provider key");
      },
      saveEpisode: async () => {
        throw new Error("Read-only library");
      },
    });
    await screen.findByRole("textbox", { name: "Title" });
    change("Title", "Local title");
    fireEvent.click(screen.getByRole("button", { name: "Compare with provider" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("No provider key");
    save();
    await waitFor(() =>
      expect(useNotificationStore.getState().items[0]?.detail).toBe("Read-only library"),
    );
    expect(screen.getByRole("textbox", { name: "Title" })).toHaveValue("Local title");
    expect((await backend.load(target)).locked_fields).toEqual([]);
  });
});
