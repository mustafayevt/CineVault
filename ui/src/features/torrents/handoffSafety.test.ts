import { afterEach, expect, it, vi } from "vitest";
import { openBrowserLink, setTorrentBackend } from "./torrentBackend";
import { useToastStore } from "../toasts/toastStore";
import { openRelease } from "./torrentActions";
import { release, spiedBackend } from "./torrentHarness";

afterEach(() => {
  setTorrentBackend(null);
  vi.restoreAllMocks();
  vi.useRealTimers();
  useToastStore.setState({ toasts: [], history: [] });
});
it("suppresses overlapping handoffs of the same info hash and lets failed requests retry", async () => {
  vi.useFakeTimers();
  const backend = spiedBackend();
  backend.openMagnet = vi
    .fn()
    .mockRejectedValueOnce(new Error("busy"))
    .mockResolvedValue(undefined);
  setTorrentBackend(backend);
  const item = release();
  const one = openRelease(item);
  expect(await openRelease({ ...item, magnet: item.magnet + "&dn=other" })).toBe(false);
  expect(await one).toBe(false);
  expect(await openRelease(item)).toBe(true);
  expect(await openRelease(item)).toBe(false);
  vi.advanceTimersByTime(2001);
  expect(await openRelease(item)).toBe(true);
  expect(backend.openMagnet).toHaveBeenCalledTimes(3);
});
it("asks for browser confirmation, offers Copy, and does not mark a wish sent", async () => {
  const backend = spiedBackend();
  setTorrentBackend({ ...backend, browserHandoff: true, openMagnet: async () => {} });
  expect(await openRelease(release())).toBe(false);
  expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
    message: expect.stringMatching(/Check your browser/),
    action: { label: "Copy magnet link" },
  });
});
it("only opens valid links of the expected type without leaking a referrer", () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  const magnet = release().magnet ?? "";
  for (const bad of [
    "data:,bad",
    "file:///bad",
    "https://user:pass@example.com",
    "https:///example.com",
    "https://example.com\\evil",
    magnet,
  ])
    expect(() => openBrowserLink(bad, "web")).toThrow();
  for (const bad of [
    "magnet:?xt=urn:btih:x",
    "https://example.com",
    magnet + "&foo=bar",
    magnet + "&dn=" + "a".repeat(9000),
    magnet + "&xt=urn:btih:other",
  ])
    expect(() => openBrowserLink(bad, "magnet")).toThrow();
  expect(open).not.toHaveBeenCalled();
  openBrowserLink(magnet, "magnet");
  openBrowserLink("https://example.com/example.torrent", "web");
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenLastCalledWith(
    "https://example.com/example.torrent",
    "_blank",
    "noopener,noreferrer",
  );
});
