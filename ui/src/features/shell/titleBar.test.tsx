import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MAXIMIZE_BUTTON_ID } from "./CaptionButtons";
import { installDesktopGuards } from "./desktopGuards";
import type { Platform } from "./platform";
import { TitleBar } from "./TitleBar";
import type { WindowApi } from "./windowApi";

function fakeWindow(maximized = false): WindowApi {
  return {
    minimize: vi.fn().mockResolvedValue(undefined),
    toggleMaximize: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    isMaximized: vi.fn().mockResolvedValue(maximized),
    onResized: vi.fn().mockResolvedValue(() => {}),
  };
}

function renderBar(platform: Platform, path: string, api: WindowApi | null = fakeWindow()) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <TitleBar platform={platform} windowApi={api} />
      </>
    ),
  });
  const routes = ["/library", "/history", "/scrape", "/rename"].map((to) =>
    createRoute({ getParentRoute: () => rootRoute, path: to, component: () => null }),
  );
  const router = createRouter({
    routeTree: rootRoute.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
  return router;
}

describe("the title bar", () => {
  it("centres search between the history controls, current workspace and window controls", async () => {
    renderBar("windows", "/library");
    const bar = await screen.findByTestId("title-row");
    expect(bar).toHaveAttribute("data-tauri-drag-region");
    expect(bar.className).toContain("h-[61px]");
    expect(screen.getByText("Library")).toHaveAttribute("data-tauri-drag-region");
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Forward" })).toBeDisabled();
    expect(bar.className).toContain("bg-transparent");
    const search = screen.getByRole("combobox", { name: "Search library" });
    expect(search).toHaveAttribute("placeholder", "Search movies, shows, people");
    expect(bar).toContainElement(search);
    // Both sides are equal flex columns, so the field sits in the middle of the bar.
    const sides = Array.from(bar.children).filter((child) => child.tagName === "DIV");
    expect(sides).toHaveLength(2);
    for (const side of sides) {
      expect(side.className).toContain("flex-1");
      expect(side).toHaveAttribute("data-tauri-drag-region");
    }
  });

  it("shows the Ctrl F hint on Windows", async () => {
    renderBar("windows", "/library");
    expect(await screen.findByText("Ctrl F")).toBeInTheDocument();
  });

  it("shows the command key hint on macOS and no caption buttons", async () => {
    renderBar("macos", "/library");
    expect(await screen.findByText("⌘ F")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Minimize" })).toBeNull();
  });

  it("keeps the Windows caption buttons together on the right and wires them", async () => {
    const api = fakeWindow();
    renderBar("windows", "/library", api);
    const group = await screen.findByRole("group", { name: "Window controls" });
    expect(group).toHaveClass("self-stretch");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Minimize" }));
    await user.click(screen.getByRole("button", { name: "Maximize" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(api.minimize).toHaveBeenCalled();
    expect(api.toggleMaximize).toHaveBeenCalled();
    expect(api.close).toHaveBeenCalled();
    expect(group.parentElement).toHaveAttribute("data-tauri-drag-region");
  });

  it("puts the same caption buttons on Linux and wires them", async () => {
    const api = fakeWindow();
    renderBar("linux", "/library", api);
    expect(await screen.findByText("Ctrl F")).toBeInTheDocument();
    const group = await screen.findByRole("group", { name: "Window controls" });
    expect(group.parentElement).toHaveAttribute("data-tauri-drag-region");
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Minimize" }));
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(api.minimize).toHaveBeenCalled();
    expect(api.close).toHaveBeenCalled();
  });

  it("gives the maximize button the id the native snap-layout region targets", async () => {
    renderBar("windows", "/library");
    expect(MAXIMIZE_BUTTON_ID).toBe("cv-caption-maximize");
    expect(await screen.findByRole("button", { name: "Maximize" })).toHaveAttribute(
      "id",
      MAXIMIZE_BUTTON_ID,
    );
  });

  it("switches the maximize button to Restore while the window is maximized", async () => {
    renderBar("windows", "/library", fakeWindow(true));
    expect(await screen.findByRole("button", { name: "Restore" })).toHaveAttribute(
      "id",
      MAXIMIZE_BUTTON_ID,
    );
  });

  it("opens the Library with ?q= on Enter", async () => {
    const router = renderBar("windows", "/history");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("combobox"), "blade runner{Enter}");
    await waitFor(() => expect(router.state.location.pathname).toBe("/library"));
    expect(router.state.location.search).toEqual({ q: "blade runner" });
  });

  it("keeps the Library's other choices when searching from the Library", async () => {
    const router = renderBar("windows", "/library?view=table");
    const user = userEvent.setup();
    await user.type(await screen.findByRole("combobox"), "heat{Enter}");
    await waitFor(() => expect(router.state.location.search).toMatchObject({ q: "heat" }));
    expect(router.state.location.search).toMatchObject({ view: "table" });
  });

  it("shows the query of the address and clears it with Esc", async () => {
    const router = renderBar("windows", "/library?q=heat");
    const field = await screen.findByRole("combobox");
    expect(field).toHaveValue("heat");
    const user = userEvent.setup();
    await user.click(field);
    // A populated suggestion list consumes its own Escape before the query clears.
    await waitFor(() => expect(field).toHaveAttribute("aria-expanded", "true"));
    await user.keyboard("{Escape}");
    expect(field).toHaveValue("heat");
    await user.keyboard("{Escape}");
    expect(field).toHaveValue("");
    await waitFor(() => expect(router.state.location.search).toEqual({}));
  });

  it("follows the address when it changes", async () => {
    const router = renderBar("windows", "/library");
    const field = await screen.findByRole("combobox");
    await act(() => router.navigate({ to: "/library", search: { q: "alien" } as never }));
    await waitFor(() => expect(field).toHaveValue("alien"));
  });

  it("takes focus with its text selected on Ctrl+F", async () => {
    const remove = installDesktopGuards();
    renderBar("windows", "/library?q=heat");
    const field = await screen.findByRole<HTMLInputElement>("combobox");
    await userEvent.setup().keyboard("{Control>}f{/Control}");
    expect(field).toHaveFocus();
    expect(field.selectionStart).toBe(0);
    expect(field.selectionEnd).toBe(4);
    remove();
  });
});

describe("back and forward", () => {
  it("goes back and forward from the title bar, Alt+arrows and the mouse side buttons", async () => {
    const user = userEvent.setup();
    const router = renderBar("windows", "/library");
    await act(() => router.navigate({ to: "/scrape" }));
    await act(() => router.navigate({ to: "/rename" }));
    await user.click(screen.getByRole("button", { name: "Back" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/scrape"));
    fireEvent.keyDown(window, { key: "ArrowLeft", altKey: true });
    await waitFor(() => expect(router.state.location.pathname).toBe("/library"));
    fireEvent.mouseUp(window, { button: 4 });
    await waitFor(() => expect(router.state.location.pathname).toBe("/scrape"));
    fireEvent.keyDown(window, { key: "ArrowRight", altKey: true });
    await waitFor(() => expect(router.state.location.pathname).toBe("/rename"));
    fireEvent.mouseUp(window, { button: 3 });
    await waitFor(() => expect(router.state.location.pathname).toBe("/scrape"));
  });

  it("stops the webview's own handling, so a press never moves twice", async () => {
    renderBar("windows", "/library");
    await screen.findByTestId("title-row");
    const key = new KeyboardEvent("keydown", { key: "ArrowLeft", altKey: true, cancelable: true });
    window.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    const side = new MouseEvent("mousedown", { button: 3, cancelable: true });
    window.dispatchEvent(side);
    expect(side.defaultPrevented).toBe(true);
  });

  it("leaves Alt+arrows to a text field", async () => {
    const router = renderBar("windows", "/library");
    await act(() => router.navigate({ to: "/scrape" }));
    const field = document.createElement("input");
    document.body.append(field);
    fireEvent.keyDown(field, { key: "ArrowLeft", altKey: true });
    expect(router.state.location.pathname).toBe("/scrape");
    field.remove();
  });
});
