import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { SettingsNav } from "./SettingsNav";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the current section in view on a phone without moving keyboard focus", () => {
  const scrollBy = vi.fn();
  const resize = vi.fn<(callback: ResizeObserverCallback) => void>();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: ResizeObserverCallback) {
        resize(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  const entries = [
    { id: "one", label: "First" },
    { id: "two", label: "Last" },
  ];
  const nav = (active: string) => (
    <SettingsNav entries={entries} active={active} onSelect={vi.fn()} />
  );
  const { rerender } = render(nav("one"));
  const container = screen.getByRole("navigation");
  const first = screen.getByRole("button", { name: "First" });
  const last = screen.getByRole("button", { name: "Last" });
  first.focus();
  Object.defineProperty(container, "scrollBy", { value: scrollBy });
  Object.defineProperty(container, "scrollWidth", { value: 600 });
  Object.defineProperty(container, "clientWidth", { value: 320 });
  vi.spyOn(container, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 320, 60));
  vi.spyOn(last, "getBoundingClientRect").mockReturnValue(new DOMRect(360, 0, 80, 44));
  rerender(nav("two"));
  expect(last).toHaveAttribute("aria-current", "true");
  expect(scrollBy).toHaveBeenCalledWith({ left: 120 });
  expect(first).toHaveFocus();
  vi.spyOn(last, "getBoundingClientRect").mockReturnValue(new DOMRect(-20, 0, 80, 44));
  resize.mock.calls.at(-1)?.[0]([], new ResizeObserver(() => {}));
  expect(scrollBy).toHaveBeenLastCalledWith({ left: -20 });
});
