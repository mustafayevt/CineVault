import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import { commands } from "../../bindings";
import type { BackupSummaryDto } from "../../bindings";
import { BackupsSection } from "./BackupsSection";

const name = "manual-20260822-120000-123456789.db";
const summary: BackupSummaryDto = {
  directory: "/data/backups",
  unavailable: false,
  keep: 7,
  interval_days: 1,
  copies: [name, "library-2026-08-10.db"],
  pending: null,
  created: null,
  report: null,
};

function backend() {
  return vi.spyOn(commands, "manageBackups").mockImplementation(async (action) => {
    const data = { ...summary };
    if (action.kind === "verify")
      data.report = {
        digest: "reviewed",
        schema: 110,
        settings: 2,
        items: 25,
        files: 40,
        missing: 1,
        inaccessible: 0,
        changed: 2,
        examples: ["/media/absent.mkv"],
        canceled_jobs: 1,
      };
    if (action.kind === "schedule") data.pending = action.name;
    return { status: "ok", data };
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps verification separate from restore and clears approval when the selection changes", async () => {
  const manage = backend();
  const user = userEvent.setup();
  render(<BackupsSection />);
  await user.click(screen.getByRole("button", { name: "Manage backups" }));
  expect(screen.queryByText("Restore on next restart")).toBeNull();
  await user.click(screen.getByText("Verify and compare"));
  expect(screen.getByText(/1 missing/)).toBeVisible();
  expect(screen.getByText("Restore on next restart").closest("button")).toBeDisabled();
  await user.click(screen.getByRole("checkbox"));
  fireEvent.change(screen.getByRole("combobox", { name: "What to restore" }), {
    target: { value: "profiles" },
  });
  expect(screen.getByRole("checkbox")).not.toBeChecked();
  await user.click(screen.getByRole("checkbox"));
  await user.click(screen.getByText("Restore on next restart"));
  expect(manage).toHaveBeenLastCalledWith(
    { kind: "schedule", digest: "reviewed", scope: "profiles", name },
    null,
  );
  await user.click(screen.getByText("Cancel restore"));
  expect(manage).toHaveBeenLastCalledWith({ kind: "cancel" }, null);
  await user.click(screen.getByText("Verify and compare"));
  fireEvent.change(screen.getByRole("combobox", { name: "Choose a backup" }), {
    target: { value: "library-2026-08-10.db" },
  });
  expect(screen.queryByText("Restore on next restart")).toBeNull();
});

it("keeps host folder controls off the web and requires the owner password", async () => {
  vi.stubGlobal("__CINEVAULT_TRANSPORT__", "server");
  const manage = backend();
  const user = userEvent.setup();
  render(<BackupsSection />);
  await user.click(screen.getByText("Manage backups"));
  expect(screen.queryByText("New parent folder")).toBeNull();
  await user.click(screen.getByText("Verify and compare"));
  await user.click(screen.getByRole("checkbox"));
  expect(screen.getByText("Restore on next restart").closest("button")).toBeDisabled();
  await user.type(screen.getByLabelText("Current owner password"), "example");
  await user.click(screen.getByText("Restore on next restart"));
  expect(manage).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "schedule" }), "example");
});

it("clears a failed verification and rejects invalid retention limits", async () => {
  const manage = backend();
  const user = userEvent.setup();
  render(<BackupsSection />);
  await user.click(screen.getByText("Manage backups"));
  await user.click(screen.getByText("Verify and compare"));
  manage.mockResolvedValueOnce({ status: "error", error: "Damaged copy" });
  await user.click(screen.getByText("Verify and compare"));
  expect(screen.getByRole("alert")).toHaveTextContent("Damaged copy");
  expect(screen.queryByText("Restore on next restart")).toBeNull();
  fireEvent.change(screen.getByLabelText("Scheduled copies to keep"), { target: { value: "0" } });
  expect(screen.getByText("Save schedule").closest("button")).toBeDisabled();
});

it("keeps recovery controls available when a backup drive is offline", async () => {
  const manage = backend();
  manage
    .mockResolvedValueOnce({
      status: "ok",
      data: { ...summary, unavailable: true, pending: name, copies: [] },
    })
    .mockResolvedValueOnce({ status: "ok", data: { ...summary, unavailable: true, copies: [] } });
  const user = userEvent.setup();
  render(<BackupsSection />);
  await user.click(screen.getByRole("button", { name: "Manage backups" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("unavailable");
  await user.click(screen.getByText("Cancel restore"));
  expect(screen.queryByText("Back up now")).toBeNull();
  expect(await screen.findByText("Use the default folder")).toBeVisible();
});
