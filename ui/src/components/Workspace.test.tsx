import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WorkspaceEmpty, WorkspaceError, WorkspaceLoading, WorkspaceToolbar } from "./Workspace";

describe("Workspace controls", () => {
  it("anchors the divider and actions to the same desktop and narrow pane insets", () => {
    const { container } = render(<WorkspaceToolbar wrap>Actions</WorkspaceToolbar>);
    const bar = container.querySelector("[data-workspace-toolbar]");
    expect(bar).toHaveClass("min-h-12", "flex-wrap", "px-(--inset)", "@max-[640px]/pane:px-4");
    expect(bar?.querySelector("[aria-hidden]")).toHaveClass(
      "inset-x-(--inset)",
      "@max-[640px]/pane:inset-x-4",
    );
  });

  it("leaves recovery actions reachable with Tab and Enter", async () => {
    const retry = vi.fn();
    const user = userEvent.setup();
    render(<WorkspaceError message="Unavailable" retry="Try again" onRetry={retry} />);
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Unavailable")).toHaveClass("[overflow-wrap:anywhere]");
    await user.tab();
    expect(within(alert).getByRole("button", { name: "Try again" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(retry).toHaveBeenCalledOnce();
  });

  it("reserves list rows at the selected density until the response arrives", () => {
    const { rerender } = render(<WorkspaceLoading label="Titles" rows={3} />);
    const busy = screen.getByRole("status", { name: "Titles", busy: true });
    expect(busy.querySelectorAll("[data-shape=row]")).toHaveLength(3);
    expect(busy.firstChild).toHaveClass("h-(--h-row)");
    rerender(<WorkspaceEmpty heading="No titles" description="Import a title" inline />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "No titles" })).toHaveClass(
      "type-card-title",
    );
    expect(screen.getByText("Import a title")).toHaveClass("type-body");
  });
});
