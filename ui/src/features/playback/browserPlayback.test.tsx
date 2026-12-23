import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { currentPlaybackBackend } from "./playbackBackend";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("asks for the full playlist before playing a stacked video", async () => {
  vi.stubGlobal("__CINEVAULT_TRANSPORT__", "server");
  vi.stubGlobal("open", vi.fn());
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ title: "Film", parts: 2 })));
  const outcome = await currentPlaybackBackend().play("123");
  expect(fetch).toHaveBeenCalledWith("/api/media/123");
  expect(outcome).toEqual({ player: "browser", parts: 2, opened: 2 });
  const { BrowserPlayer } = await import("./BrowserPlayer");
  render(<BrowserPlayer />);
  const player = () => document.querySelector("video") as HTMLVideoElement;
  expect(screen.getByRole("dialog", { name: "Film" })).toBeInTheDocument();
  expect(player()).toHaveAttribute("src", "/api/media/123/0");
  fireEvent.ended(player());
  expect(player()).toHaveAttribute("src", "/api/media/123/1");
  expect(player().autoplay).toBe(true);
  fireEvent.ended(player());
  expect(player()).toHaveAttribute("src", "/api/media/123/1");
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Part 1" }));
  expect(player()).toHaveAttribute("src", "/api/media/123/0");
  fireEvent.error(player());
  expect(screen.getByRole("alert")).toHaveTextContent("cannot play");
  expect(screen.getByRole("link", { name: "Stream link" })).toHaveAttribute(
    "href",
    "/api/media/123/0",
  );
  expect(screen.getByRole("button", { name: "Download" }).closest("form")).toHaveAttribute(
    "action",
    "/api/media/123/0",
  );
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("reports a missing file without opening a player", async () => {
  vi.stubGlobal("__CINEVAULT_TRANSPORT__", "server");
  vi.stubGlobal("open", vi.fn());
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 404 })));
  await expect(currentPlaybackBackend().play("123")).rejects.toMatchObject({
    code: "file_missing",
  });
  expect(window.open).not.toHaveBeenCalled();
});

it("offers only native selectable tracks and keeps other tracks intact", async () => {
  vi.stubGlobal("__CINEVAULT_TRANSPORT__", "server");
  const formats = [
    {
      mime: "video/mp4",
      video: "AVC",
      codecId: "avc1.42E01E",
      audio: ["AAC", "AAC"],
      subtitles: 1,
    },
    { mime: "video/x-matroska", video: "HEVC", codecId: "", audio: ["DTS", "AAC"], subtitles: 0 },
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ title: "Film", parts: 2, formats })),
  );
  const probe = vi.spyOn(HTMLMediaElement.prototype, "canPlayType").mockReturnValue("probably");
  const { BrowserPlayer } = await import("./BrowserPlayer");
  await currentPlaybackBackend().play("123");
  render(<BrowserPlayer />);
  const video = document.querySelector("video") as HTMLVideoElement;
  const audio = Object.assign(new EventTarget(), {
    length: 2,
    0: { enabled: true, label: "German" },
    1: { enabled: false, label: "Italian" },
  });
  const subs = Object.assign(new EventTarget(), {
    length: 2,
    0: { kind: "metadata", mode: "hidden" },
    1: { kind: "captions", label: "Spanish", mode: "disabled" },
  });
  Object.defineProperties(video, { audioTracks: { value: audio }, textTracks: { value: subs } });
  fireEvent.loadedMetadata(video);
  expect(probe).toHaveBeenCalledWith('video/mp4; codecs="avc1.42E01E"');
  const choose = (name: string, value: string) =>
    fireEvent.change(screen.getByRole("combobox", { name }), { target: { value } });
  choose("Audio track", "1");
  expect(audio[0].enabled).toBe(false);
  expect(audio[1].enabled).toBe(true);
  choose("Subtitles", "0");
  expect(subs[1].mode).toBe("showing");
  choose("Subtitles", "off");
  expect(subs[1].mode).toBe("disabled");
  expect(subs[0].mode).toBe("hidden");
  probe.mockReturnValue("");
  fireEvent.ended(video);
  const next = document.querySelector("video") as HTMLVideoElement;
  fireEvent.loadedMetadata(next);
  expect(screen.queryByRole("combobox", { name: "Audio track" })).not.toBeInTheDocument();
  expect(screen.getByText(/does not offer audio track selection/i)).toBeInTheDocument();
  expect(screen.getByText(/might not play/i)).toBeInTheDocument();
  expect(next).toHaveAttribute("src", "/api/media/123/1");
  expect(screen.getByRole("link", { name: "Stream link" })).toHaveAttribute(
    "href",
    "/api/media/123/1",
  );
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
});
