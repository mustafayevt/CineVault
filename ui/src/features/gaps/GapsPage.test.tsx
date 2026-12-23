import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider, createMemoryHistory, createRouter } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { router as appRouter } from "../../router";
import * as backend from "./gapBackend";

function open() {
  const router = createRouter({
    routeTree: appRouter.routeTree,
    history: createMemoryHistory({ initialEntries: ["/gaps"] }),
  });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return router;
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe("Missing titles workspace", () => {
  it("opens from the sidebar and narrows by episode without leaving the workspace", async () => {
    const user = userEvent.setup();
    open();
    expect(await screen.findByRole("link", { name: "Missing titles" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    const field = await screen.findByRole("searchbox", { name: "Filter by title or episode" });
    await user.type(field, "S02E03");
    const panel = await screen.findByRole("complementary", { name: "Severance" });
    expect(within(panel).getByText("Who Is Alive?")).toBeVisible();
    expect(within(panel).queryByText("S01E05")).toBeNull();
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Upcoming" }));
    expect(await screen.findByText("Cold Harbor")).toBeVisible();
    expect(screen.queryByText("Who Is Alive?")).toBeNull();
  });
  it("opens a scoped Wishlist draft for an episode", async () => {
    const user = userEvent.setup();
    const router = open();
    await user.click(await screen.findByRole("button", { name: /Severance/ }));
    const [first] = await screen.findAllByRole("button", { name: /Add to Wishlist/ });
    if (!first) throw new Error("Missing Wishlist action");
    await user.click(first);
    await waitFor(() => expect(router.state.location.pathname).toBe("/torrents/wishlist"));
    expect(router.state.location.search).toMatchObject({
      add: "show:95396",
      season: 1,
      episode: 5,
    });
  });
  it("does not present unknown coverage as a complete library", async () => {
    const user = userEvent.setup();
    vi.spyOn(backend, "loadGaps").mockResolvedValueOnce({
      shows: [],
      collections: [{ id: "1", title: "Only", owned: 2, missing: [], coverageKnown: false }],
    });
    open();
    expect(await screen.findByText("Some titles need metadata")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "See all titles" }));
    expect(await screen.findByRole("complementary", { name: "Only" })).toBeVisible();
  });
  it("reports errors and retries, distinguishing unknown coverage from no gaps", async () => {
    const user = userEvent.setup();
    vi.spyOn(backend, "loadGaps").mockRejectedValueOnce(new Error("unavailable"));
    open();
    const error = await screen.findByRole("alert");
    await user.click(within(error).getByRole("button", { name: "Refresh" }));
    await user.click(await screen.findByRole("button", { name: "All" }));
    await user.click(await screen.findByRole("button", { name: /The Lost Kingdom/ }));
    expect(await screen.findByText(/No list available/)).toBeVisible();
    expect(screen.queryByText("No known gaps")).toBeNull();
  });
});
