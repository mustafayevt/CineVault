import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LibraryHealth } from "./LibraryHealth";
import { setLibraryBackend } from "./libraryBackend";
import { resetLibraryStore, useLibraryStore } from "./libraryStore";
import { createSyntheticBackend } from "./syntheticLibrary";

async function openHealth(kind: "movies" | "shows", total = 12) {
  const backend = createSyntheticBackend(total);
  // Include several clear results alongside actionable issues.
  setLibraryBackend({ ...backend, facetValues: async () => [] });
  const user = userEvent.setup();
  const clearText = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LibraryHealth kind={kind} clearText={clearText} />
    </QueryClientProvider>,
  );
  const trigger = screen.getByRole("button", { name: "Library health" });
  await user.click(trigger);
  const dialog = within(await screen.findByRole("dialog", { name: "Library health" }));
  return { user, trigger, dialog, clearText };
}

afterEach(() => {
  setLibraryBackend(null);
  resetLibraryStore();
});

describe("Library health groups", () => {
  it("keeps clear checks visible, disabled and separate from actions", async () => {
    const { dialog, user, trigger, clearText } = await openHealth("movies");
    const files = within(await dialog.findByRole("group", { name: "Files and matches" }));
    expect(files.getAllByRole("button")).toHaveLength(4);
    expect(files.getByRole("button", { name: /^Copies \d+/ })).toBeInTheDocument();
    const artwork = within(dialog.getByRole("group", { name: "Artwork" }));
    expect(artwork.getAllByRole("button")).toHaveLength(3);
    const clear = artwork.getByRole("button", { name: "No poster 0" });
    expect(clear).toBeDisabled();
    await user.click(clear);
    expect(clearText).not.toHaveBeenCalled();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
  });

  it("keeps TV checks in scope and opens the selected check by keyboard", async () => {
    const { dialog, user, clearText } = await openHealth("shows", 181);
    const details = within(await dialog.findByRole("group", { name: "Details and subtitles" }));
    expect(dialog.queryByRole("button", { name: /^Copies / })).toBeNull();
    const subs = details.getByRole("button", { name: /^Missing subtitles [1-9]/ });
    subs.focus();
    await user.keyboard("{Enter}");
    expect(clearText).toHaveBeenCalledOnce();
    expect(useLibraryStore.getState().tv.filters.groups).toMatchObject([
      [{ id: "missing_subtitles" }],
    ]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps a new library free of empty check groups", async () => {
    const { dialog } = await openHealth("movies", 0);
    expect(await dialog.findByText("There are no titles to check yet.")).toBeVisible();
    expect(dialog.queryByRole("group")).toBeNull();
  });
});
