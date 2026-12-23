import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useToastStore } from "../toasts/toastStore";
import {
  createSyntheticTvBackend,
  SYNTHETIC_SHOW_ID,
  syntheticShowDetail,
} from "../tv/syntheticTv";
import { setTvBackend } from "../tv/tvBackend";
import type { EpisodeWrite, TvBackend } from "../tv/tvBackend";
import { EpisodePanel } from "./EpisodePanel";

function renderEpisode(backend: TvBackend) {
  const episode = syntheticShowDetail().episodes[0];
  if (!episode) throw new Error("Fixture has no episodes");
  setTvBackend(backend);
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => <EpisodePanel episodeId={episode.id} showId={SYNTHETIC_SHOW_ID} />,
    }),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  setTvBackend(null);
  useToastStore.setState({ toasts: [] });
});

describe("the episode panel", () => {
  it("lets the user retry a failed episode read in place", async () => {
    const backend = createSyntheticTvBackend();
    const episode = vi.fn(backend.episode).mockRejectedValueOnce(new Error("Library busy"));
    renderEpisode({ ...backend, episode });
    expect(await screen.findByRole("alert")).toHaveTextContent("Library busy");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("button", { name: "Scrape episode" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Tags" })).not.toBeInTheDocument();
    expect(episode).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retries an unavailable NFO without hiding the other details", async () => {
    const backend = createSyntheticTvBackend();
    const episodeNfo = vi
      .fn(backend.episodeNfo)
      .mockRejectedValueOnce(new Error("Drive unavailable"));
    renderEpisode({ ...backend, episodeNfo });
    expect(await screen.findByRole("alert")).toHaveTextContent("Drive unavailable");
    expect(screen.getByRole("button", { name: "Scrape episode" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(episodeNfo).toHaveBeenCalledTimes(2);
  });

  const empty: EpisodeWrite = { item_locked: false, written: [], locked_fields: [], kept: [] };
  it.each([
    [{ ...empty, item_locked: true }, /is locked.*[Nn]othing changed/],
    [{ ...empty, locked_fields: ["plot"] }, /No fields changed.*Locked.*Plot/],
    [
      { ...empty, written: ["title"], locked_fields: ["plot", "runtime"] },
      /Scraped .*Locked.*Plot.*Runtime/,
    ],
    [{ ...empty, kept: ["title"] }, /No fields changed.*Kept.*Title/],
    [{ ...empty, written: ["plot"] }, /^Scraped /],
  ] satisfies [EpisodeWrite, RegExp][])(
    "reports the actual scrape outcome %j",
    async (write, expected) => {
      renderEpisode({ ...createSyntheticTvBackend(), scrapeEpisode: async () => write });
      fireEvent.click(await screen.findByRole("button", { name: "Scrape episode" }));
      await waitFor(() => expect(useToastStore.getState().toasts).toHaveLength(1));
      expect(useToastStore.getState().toasts[0]?.message).toMatch(expected);
    },
  );
});
