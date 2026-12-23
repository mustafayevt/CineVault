/**
 * React ref for a horizontal toolbar. Keep one tab stop, including after an
 * action becomes unavailable. Buttons that explain a disabled state can
 * still receive focus. Portalled menus handle their own keys.
 */
export function toolbarFocus(bar: HTMLDivElement) {
  const buttons = () =>
    [...bar.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].filter(
      (button) => button.closest('[role="toolbar"]') === bar && !button.closest('[role="menu"]'),
    );
  const sync = () => {
    const items = buttons();
    const selected =
      items.find((item) => item === document.activeElement) ??
      items.find((item) => item.getAttribute("tabindex") === "0") ??
      items[0];
    for (const item of items) item.tabIndex = item === selected ? 0 : -1;
  };
  const move = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
      return;
    const items = buttons();
    const index = items.findIndex((item) => item === event.target);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case "Home":
        next = 0;
        break;
      case "End":
        next = items.length - 1;
        break;
      case "ArrowLeft":
        next = (index + items.length - 1) % items.length;
        break;
      case "ArrowRight":
        next = (index + 1) % items.length;
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };
  sync();
  const observer = new MutationObserver(sync);
  observer.observe(bar, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["disabled"],
  });
  bar.addEventListener("focusin", sync);
  bar.addEventListener("keydown", move);
  return () => {
    observer.disconnect();
    bar.removeEventListener("focusin", sync);
    bar.removeEventListener("keydown", move);
  };
}
