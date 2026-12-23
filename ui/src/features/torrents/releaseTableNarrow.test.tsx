import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { restoreLayout, stubLayout } from "../../test/layout";
import { ReleaseTable } from "./ReleaseTable";
import { release } from "./torrentHarness";

/** Lays the work pane (`main`) out at a width, as the browser would on a phone or a tablet. */
function paneWidth(width: number) {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.tagName === "MAIN" ? width : 0;
  });
}

function renderTable(details = false) {
  render(
    <main>
      <ReleaseTable
        releases={[release()]}
        sources={[{ id: "torrentio", name: "Torrentio" }]}
        owned={null}
        {...(details ? { onDetails: vi.fn() } : {})}
        sort={{ column: "seeders", direction: "desc" }}
        onSort={() => undefined}
      />
    </main>,
  );
  return screen.getAllByRole("columnheader").map((header) => header.textContent ?? "");
}

afterEach(() => {
  vi.restoreAllMocks();
  restoreLayout();
});

describe("the release table on narrow panes", () => {
  it.each([false, true])("reserves complete touch targets with Details %s", (details) => {
    stubLayout();
    paneWidth(310);
    renderTable(details);
    const header = screen.getByRole("columnheader", { name: "Actions" });
    // The outer edge reserves 16px, a pair of touch buttons also needs a 4px gap.
    expect(header.style.width).toBe(details ? "100px" : "56px");
    expect(header.firstElementChild).toHaveClass("@max-[640px]/pane:pr-4", "pl-0");
    const button = screen.getByRole("button", { name: "Send to torrent app" });
    expect(button).toHaveClass("size-(--h-btn)");
  });
  it("keeps every column at desktop widths", () => {
    paneWidth(1100);
    const headers = renderTable().join(" ");
    for (const label of ["Quality", "Release name", "Size", "Seeders", "Source", "Age"]) {
      expect(headers).toContain(label);
    }
  });

  it("leaves out the source and the age on a tablet", () => {
    paneWidth(804);
    const headers = renderTable().join(" ");
    expect(headers).toContain("Quality");
    expect(headers).toContain("Seeders");
    expect(headers).not.toContain("Source");
    expect(headers).not.toContain("Age");
  });

  it("keeps the name, the size and Send on a phone, with the quality in the name", () => {
    paneWidth(374);
    const headers = renderTable().join(" ");
    expect(headers).toContain("Release name");
    expect(headers).toContain("Size");
    for (const label of ["Quality", "Seeders", "Source", "Age"]) {
      expect(headers).not.toContain(label);
    }
  });
});
