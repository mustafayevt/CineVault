import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { restoreLayout, stubLayout } from "../../test/layout";
import type { ProviderEvent } from "../workspaces/providerEvents";
import { SourceIssues } from "./SourceIssues";
import { indexerContacts, observedReleaseTransport, sourceContacts } from "./sourceContacts";
import { setTorrentBackend } from "./torrentBackend";
import type { IndexerInfo, SearchStart, TorrentRelease } from "./torrentBackend";
import { renderTorrents, spiedBackend } from "./torrentHarness";

beforeEach(() => {
  stubLayout();
  window.localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  restoreLayout();
  setTorrentBackend(null);
});

const working: IndexerInfo = {
  id: "sample",
  name: "Example",
  state: "working",
  checkedAt: 1000,
  userOff: false,
  reason: null,
};

it("remembers the last successful contact across later errors, disabled and stale checks", () => {
  indexerContacts([working]);
  indexerContacts([{ ...working, state: "unreachable", checkedAt: 2000, reason: "no answer" }]);
  indexerContacts([{ ...working, checkedAt: 900 }]);
  indexerContacts([{ ...working, userOff: true, checkedAt: 3000 }]);
  expect([...sourceContacts()]).toEqual([["indexer:sample", 1000]]);
  expect(indexerContacts([{ ...working, checkedAt: 4000 }]).get("indexer:sample")).toBe(4000);
});

it("continues to show current observations when local storage is not available", () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("denied");
  });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("full");
  });
  expect(indexerContacts([working]).get("indexer:sample")).toBe(1000);
});

it("records a complete empty answer but ignores partial, cancelled and late responses", () => {
  const backend = spiedBackend();
  const replies: ((event: ProviderEvent<TorrentRelease>) => void)[] = [];
  const starts: ((start: SearchStart) => void)[] = [];
  backend.releaseTransport = (start) => ({
    start: (_, emit) => {
      replies.push(emit);
      if (start) starts.push(start);
    },
    retry: vi.fn(),
    cancel: vi.fn(),
  });
  const onStart = vi.fn();
  const observed = observedReleaseTransport(backend, onStart);
  const event = { kind: "results" as const, provider: "indexer:sample", items: [] };
  observed.start({ searchId: "old", query: "private" }, vi.fn());
  replies[0]?.({ ...event, kind: "partial" });
  replies[0]?.({ kind: "done" });
  observed.cancel("old");
  observed.start({ searchId: "new", query: "private" }, vi.fn());
  starts[0]?.({ sources: [] });
  replies[0]?.(event);
  expect(onStart).not.toHaveBeenCalled();
  expect(sourceContacts().size).toBe(0);
  replies[1]?.(event);
  expect(sourceContacts().get(event.provider)).toBeGreaterThan(0);
  expect(window.localStorage.getItem("cinevault.torrents.contacts.v1")).not.toContain("private");
});

it("explains a rejected key and shows a previous success without exposing the provider message", () => {
  indexerContacts([working]);
  render(
    <SourceIssues
      search={{
        sources: [{ id: "indexer:sample", name: "Example", kind: "indexer", skipped: null }],
        providers: [
          {
            provider: "indexer:sample",
            state: "rejected",
            count: 0,
            reason: "private",
            retryable: false,
          },
        ],
        retry: vi.fn(),
      }}
    />,
  );
  const user = userEvent.setup();
  return user.click(screen.getByText("1 source needs attention")).then(() => {
    expect(screen.getByText(/Last successful contact/)).toBeVisible();
    expect(screen.getByText(/Check the API key/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(document.body.textContent).not.toContain("private");
  });
});

it("retries only the selected indexer while keeping results from other sources", async () => {
  const user = userEvent.setup();
  const backend = spiedBackend({ failing: ["idx-limetorrents", "knaben"] });
  const make = backend.releaseTransport;
  const retried: string[] = [];
  backend.releaseTransport = (onStart) => {
    const transport = make(onStart);
    return {
      ...transport,
      retry(id, source) {
        retried.push(source);
        transport.retry(id, source);
      },
    };
  };
  await renderTorrents("/torrents?title=movie:1", backend);
  const grid = await screen.findByRole("grid", { name: "Releases" });
  const count = within(grid).getAllByRole("row").length;
  expect(count).toBeGreaterThan(1);
  await user.click(await screen.findByText("2 sources need attention"));
  expect(screen.getAllByText(/Too many requests/)).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Retry LimeTorrents (indexer)" }));
  expect(retried).toEqual(["idx-limetorrents"]);
  expect(backend.releaseStarts).toHaveLength(1);
  await waitFor(() => expect(sourceContacts().has("idx-limetorrents")).toBe(true));
  expect(screen.getByRole("button", { name: "Retry Knaben" })).toBeVisible();
  expect(within(grid).getAllByRole("row").length).toBeGreaterThanOrEqual(count);
});
