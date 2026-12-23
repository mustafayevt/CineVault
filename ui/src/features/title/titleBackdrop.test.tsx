import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { BACKDROP_SLOT_ID } from "./backdropSlot";
import { TitleBackdrop } from "./TitleBackdrop";

describe("TitleBackdrop", () => {
  it("keeps both themes' artwork fades anchored to the poster and ending in the window colour", () => {
    // jsdom cannot resolve color-mix inside a gradient. Check the stops on the fade layer itself.
    const styles = readFileSync(resolve(__dirname, "title.css"), "utf8");
    const fades = [...styles.matchAll(/\.cv-title-backdrop-fade\s*\{([^}]+)\}/gu)];
    expect(fades).toHaveLength(2);
    for (const [index, stops] of [
      [0, [5, 64, 82]],
      [1, [36, 78, 90]],
    ] as const) {
      const css = fades[index]?.[1]?.replace(/\s+/gu, " ");
      const [top, title, body] = stops;
      expect(css).toMatch(/linear-gradient\(\s*to bottom,/u);
      expect(css).toContain(`var(--surface-window) ${top}%, transparent) 0%`);
      expect(css).toContain(
        `var(--surface-window) ${title}%, transparent) calc(var(--title-lead) + 24px)`,
      );
      expect(css).toContain(
        `var(--surface-window) ${body}%, transparent) calc(var(--title-lead) + 132px)`,
      );
      expect(css).toContain("var(--surface-window) 100%");
    }
  });

  it("stays in place when no shell layer exists", () => {
    const { container } = render(<TitleBackdrop height={400}>x</TitleBackdrop>);
    expect(container.querySelector(".cv-title-backdrop")).not.toBeNull();
    expect(container.querySelector("[data-in-shell]")).toBeNull();
  });

  it("is drawn into the shell's backdrop layer and follows the page scroll", () => {
    const slot = document.createElement("div");
    slot.id = BACKDROP_SLOT_ID;
    const scroller = document.createElement("main");
    scroller.setAttribute("data-route-content", "");
    scroller.getBoundingClientRect = () => new DOMRect(224, 61, 1142, 707);
    document.body.append(slot, scroller);
    const { container } = render(<TitleBackdrop height={400}>x</TitleBackdrop>);
    expect(container.querySelector(".cv-title-backdrop")).toBeNull();
    const band = slot.querySelector<HTMLElement>(".cv-title-backdrop[data-in-shell]");
    expect(band).not.toBeNull();
    expect(band?.style.getPropertyValue("--content-top")).toBe("61px");
    expect(band?.style.getPropertyValue("--content-left")).toBe("224px");
    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event("scroll"));
    expect(band?.style.transform).toBe("translateY(-120px)");
    slot.remove();
    scroller.remove();
  });
});
