import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  sessionStorage.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

function serverStreams() {
  vi.stubGlobal("__CINEVAULT_TRANSPORT__", "server");
  vi.stubGlobal("isTauri", undefined);
  vi.stubGlobal("__TAURI_INTERNALS__", undefined);
  vi.stubGlobal("__TAURI_EVENT_PLUGIN_INTERNALS__", undefined);
  const streams: Stream[] = [];
  class Stream {
    static CLOSED = 2;
    readyState = 0;
    onerror: (() => void) | null = null;
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor(readonly url: string) {
      streams.push(this);
    }
    open() {
      this.readyState = 1;
      this.onopen?.();
    }
    fail(closed: boolean) {
      this.readyState = closed ? Stream.CLOSED : 0;
      this.onerror?.();
    }
  }
  vi.stubGlobal("EventSource", Stream);
  return streams;
}

it("gives two pages separate streams even when a tab copies session storage", async () => {
  const streams = serverStreams();
  sessionStorage.setItem("cinevault.server.client", "copied-from-opener");
  const first = await import("./ipc");
  vi.resetModules();
  const second = await import("./ipc");
  const a = first.serverClientId();
  const b = second.serverClientId();
  expect(a).toBeTruthy();
  expect(b).toBeTruthy();
  expect(a).not.toBe(b);
  expect(streams.map((s) => s.url)).toEqual([`/api/stream?client=${a}`, `/api/stream?client=${b}`]);
});

it("resets subscriptions once a replacement opens, leaving native reconnects to replay", async () => {
  vi.useFakeTimers();
  const streams = serverStreams();
  const current = () => {
    const stream = streams.at(-1);
    if (!stream) throw new Error("Expected a stream connection");
    return stream;
  };
  const reset = vi.fn();
  window.addEventListener("cinevault:stream-reset", reset);
  try {
    await import("./ipc");
    const first = current();
    first.open();
    first.fail(false);
    vi.advanceTimersByTime(3000);
    first.open();
    expect(streams).toHaveLength(1);
    expect(reset).not.toHaveBeenCalled();

    first.fail(true);
    first.fail(true);
    vi.advanceTimersByTime(3000);
    expect(streams).toHaveLength(2);
    // A server still opening its library can return another 503.
    current().fail(true);
    vi.advanceTimersByTime(3000);
    expect(streams).toHaveLength(3);
    expect(reset).not.toHaveBeenCalled();

    const replacement = current();
    expect(replacement.url).toBe(first.url);
    replacement.open();
    expect(reset).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ detail: { kind: "reset" } }),
    );
    replacement.fail(false);
    replacement.open();
    expect(reset).toHaveBeenCalledTimes(1);
    replacement.onmessage?.({ data: JSON.stringify({ kind: "reset" }) });
    expect(reset).toHaveBeenCalledTimes(2);
  } finally {
    window.removeEventListener("cinevault:stream-reset", reset);
  }
});
