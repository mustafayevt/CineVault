import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { commands } from "../../bindings";
import type { SubtitleResultDto, SubtitleTargetDto } from "../../bindings";
import * as transport from "../../lib/transport";
import { currentBackend } from "../settings/settingsBackend";
import { settleSettingSaves } from "../settings/settingsStore";
import { SubtitleProvider } from "./SubtitleAccount";
import { releaseOrder } from "./releaseOrder";
import { SubtitleLink, SubtitlePage } from "./SubtitlePage";

const target: SubtitleTargetDto = {
  title: "Summit",
  filename: "Summit.S02E04.mkv",
  season: 2,
  episode: 4,
  tracks: [{ language: "en", forced: false, sdh: false, external: false }],
};
const row: SubtitleResultDto = {
  token: "scoped-choice",
  title: "Snow",
  release: "Summit.1080p",
  downloads: 57,
  forced: false,
  sdh: true,
  matched: true,
  name: "Summit.S02E04.fra.sdh.srt",
  exists: false,
};

function open({ browser = false, connected = true } = {}) {
  vi.spyOn(transport, "isBrowser").mockReturnValue(browser);
  vi.spyOn(commands, "subtitlesConfigured").mockResolvedValue({ status: "ok", data: connected });
  vi.spyOn(commands, "configureSubtitles").mockResolvedValue({ status: "ok", data: null });
  vi.spyOn(commands, "subtitleTarget").mockResolvedValue({ status: "ok", data: target });
  vi.spyOn(commands, "searchSubtitles").mockResolvedValue({
    status: "ok",
    data: [
      row,
      {
        ...row,
        token: "duplicate",
        release: "Summit.Forced",
        name: "Summit.S02E04.fra.forced.sdh.srt",
        forced: true,
        exists: true,
      },
    ],
  });
  vi.spyOn(commands, "downloadSubtitle").mockResolvedValue({
    status: "ok",
    data: { name: row.name, indexed: true },
  });
  const root = createRootRoute();
  const router = createRouter({
    routeTree: root.addChildren([
      createRoute({
        getParentRoute: () => root,
        path: "/subtitles/$itemId",
        component: SubtitlePage,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/subtitles/100"] }),
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      {browser && (
        <>
          <SubtitleLink id="100" />
          <SubtitleProvider />
        </>
      )}
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return client;
}

afterEach(async () => {
  await settleSettingSaves();
  vi.restoreAllMocks();
});

describe("manual subtitle search", () => {
  it("hides setup and entry points in the browser, even on a direct route", async () => {
    open({ browser: true });
    expect(await screen.findByText(/available in the desktop app/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Find subtitles" })).toBeNull();
    expect(commands.subtitlesConfigured).not.toHaveBeenCalled();
    expect(commands.subtitleTarget).not.toHaveBeenCalled();
    expect(commands.searchSubtitles).not.toHaveBeenCalled();
  });

  it("verifies credentials once without retaining them in settings or query data", async () => {
    const client = open({ connected: false });
    const input = await screen.findByLabelText("API key");
    expect(commands.subtitleTarget).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "fixture-key" } });
    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "fixture-user" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "fixture-password" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and save" }));
    expect(await screen.findByText(target.filename)).toBeVisible();
    expect(commands.configureSubtitles).toHaveBeenCalledExactlyOnceWith({
      key: "fixture-key",
      username: "fixture-user",
      password: "fixture-password",
    });
    expect(screen.queryByLabelText("API key")).toBeNull();
    expect((await currentBackend().load()).values).toEqual({});
    expect(JSON.stringify(client.getQueriesData({}))).not.toContain("fixture-");
    expect(commands.searchSubtitles).not.toHaveBeenCalled();
  });

  it("searches only on request, filters tracks, blocks collisions, and refreshes on save", async () => {
    open();
    const language = await screen.findByRole("combobox", { name: "Subtitle language" });
    expect(screen.getByText("A matching track is already listed.")).toBeVisible();
    expect(screen.getByText("English · Embedded")).toBeVisible();
    fireEvent.change(language, { target: { value: "fr" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Hearing impaired" }));
    expect(screen.getByText("No known track matches these preferences.")).toBeVisible();
    expect(commands.searchSubtitles).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search OpenSubtitles.com" }));
    expect(await screen.findByText("File already exists")).toBeVisible();
    expect(commands.searchSubtitles).toHaveBeenCalledExactlyOnceWith("100", "fr", false, true);
    expect(commands.downloadSubtitle).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Download Summit.Forced" })).toBeNull();
    expect(screen.getByText("Save as " + row.name)).toBeVisible();
    vi.mocked(commands.subtitleTarget).mockResolvedValue({
      status: "ok",
      data: {
        ...target,
        tracks: [...target.tracks, { language: "fr", sdh: true, forced: false, external: true }],
      },
    });
    fireEvent.click(screen.getByRole("button", { name: "Download Summit.1080p" }));
    expect(await screen.findByText("Saved " + row.name + " next to the video.")).toBeVisible();
    expect(commands.downloadSubtitle).toHaveBeenCalledExactlyOnceWith("100", row.token);
    expect(await screen.findByText("Français · External")).toBeVisible();
    expect(screen.getByText("A matching track is already listed.")).toBeVisible();
    await settleSettingSaves();
    expect((await currentBackend().load()).values).toEqual({
      "subtitles.language": "fr",
      "subtitles.sdh": true,
    });
  });

  it("clears results after a raced write and never retries a quota-bearing operation", async () => {
    open();
    vi.mocked(commands.downloadSubtitle).mockResolvedValue({ status: "error", error: "conflict" });
    fireEvent.click(await screen.findByRole("button", { name: "Search OpenSubtitles.com" }));
    fireEvent.click(await screen.findByRole("button", { name: "Download Summit.1080p" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("It was left untouched.");
    expect(screen.queryByRole("button", { name: "Download Summit.1080p" })).toBeNull();
    expect(commands.downloadSubtitle).toHaveBeenCalledTimes(1);
  });

  it("clears stale results on filter changes and reports quota errors", async () => {
    open();
    const search = await screen.findByRole("button", { name: "Search OpenSubtitles.com" });
    fireEvent.click(search);
    expect(await screen.findByText("2 results")).toBeVisible();
    fireEvent.click(screen.getByRole("checkbox", { name: "Forced dialogue" }));
    expect(screen.queryByText("2 results")).toBeNull();
    vi.mocked(commands.searchSubtitles).mockResolvedValue({ status: "error", error: "quota" });
    fireEvent.click(search);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("account or request limit"),
    );
    expect(commands.searchSubtitles).toHaveBeenLastCalledWith("100", "en", true, false);
  });
});

it("ranks a video match before a matching release name and preserves unrelated ties", () => {
  const popular = { ...row, release: "Other", matched: false };
  const same = { ...popular, release: "SUMMIT S02E04.srt", downloads: 1 };
  const unknown = { ...popular, release: "", downloads: 0 };
  const results = [popular, same, unknown, row];
  expect(releaseOrder(target.filename, results)).toEqual([row, same, popular, unknown]);
  expect(results[0]).toBe(popular);
});
