import type { LibraryType } from "../library/libraryStore";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Menu } from "lucide-react";
import { useState } from "react";

import { IconButton } from "../../components/IconButton";
import { t } from "../../i18n/catalog";
import { useShellStore } from "../../stores/shell";
import { SpotlightSearch } from "../search/Spotlight";
import { isServer } from "../../lib/transport";
import { useBackForwardInput } from "./backForward";
import { CaptionButtons } from "./CaptionButtons";
import { CommandPalette } from "./CommandPalette";
import { destinationLabel, destinationOf } from "./destinations";
import { LIBRARY_SEARCH_ATTRIBUTE } from "./desktopGuards";
import { NAV_MENU_ATTRIBUTE } from "./NavDrawer";
import type { Platform } from "./platform";
import { useNavigationHistory } from "./useNavigationHistory";
import { useWindowMaximized } from "./windowApi";
import type { WindowApi } from "./windowApi";

interface TitleBarProps {
  platform: Platform;
  /** The window to control; `null` in a plain browser. */
  windowApi: WindowApi | null;
  /** The compact layout: the menu button and Back at the left, the search filling the rest. */
  compact?: boolean;
}

/** The `q` of the current address, when the page is the Library. */
function libraryQuery(pathname: string, search: unknown): string {
  if (pathname !== "/library") return "";
  const q = (search as { q?: unknown } | undefined)?.q;
  if (typeof q === "string") return q;
  return typeof q === "number" ? String(q) : "";
}

/**
 * Windows and Linux keep their native caption targets at the right. The two flexible drag
 * regions keep Spotlight centred regardless of the current workspace name or platform.
 * Compact layouts keep just Menu and Back beside the command palette and search.
 */
export function TitleBar({ platform, windowApi, compact = false }: TitleBarProps) {
  const maximized = useWindowMaximized(windowApi);
  const nav = useNavigationHistory();
  useBackForwardInput();
  const drawerOpen = useShellStore((state) => state.navSheetOpen);
  const openDrawer = useShellStore((state) => state.setNavSheetOpen);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const destination = destinationOf(pathname);
  const urlQuery = useRouterState({
    select: (state) => libraryQuery(state.location.pathname, state.location.search),
  });
  const [text, setText] = useState(urlQuery);
  const [seen, setSeen] = useState(urlQuery);
  // The field follows the address: a link to `/library?q=heat` shows "heat" here.
  if (seen !== urlQuery) {
    setSeen(urlQuery);
    setText(urlQuery);
  }

  const open = (query: string, type?: LibraryType) => {
    const q = query.trim();
    void navigate({
      to: "/library",
      // On the Library the other choices (type, view, filters) stay; elsewhere it starts fresh.
      search: ((previous: Record<string, unknown>) => ({
        ...(pathname === "/library" ? previous : {}),
        ...(type === undefined ? {} : { type }),
        q: q === "" ? undefined : q,
      })) as never,
    });
  };

  if (compact) {
    return (
      <header
        data-testid="title-row"
        data-compact="true"
        className="flex h-[52px] shrink-0 items-center gap-1 border-b border-line-section pr-(--gutter) pl-1 select-none [&_[data-field]]:rounded-(--r-10)"
      >
        <IconButton
          icon={Menu}
          size="lg"
          aria-label={t("shell.menu")}
          aria-expanded={drawerOpen}
          aria-haspopup="dialog"
          {...{ [NAV_MENU_ATTRIBUTE]: "" }}
          onClick={() => openDrawer(true)}
        />
        <IconButton
          icon={ChevronLeft}
          size="lg"
          aria-label={t("chrome.back")}
          onClick={nav.back}
          disabled={!nav.canGoBack}
        />
        <CommandPalette platform={platform} compact />
        <SpotlightSearch
          compact
          text={text}
          setText={setText}
          shortcut=""
          fieldAttributes={{ [LIBRARY_SEARCH_ATTRIBUTE]: "" }}
          openLibrary={open}
          onClear={() => {
            setText("");
            if (urlQuery !== "") open("");
          }}
        />
      </header>
    );
  }

  return (
    <header
      data-tauri-drag-region
      data-testid="title-row"
      className="@container flex h-[61px] shrink-0 items-center border-b border-line-section bg-transparent select-none [&_[data-field]]:h-[max(35px,var(--h-field))]! [&_[data-field]]:rounded-(--r-10) [&_[data-field]:focus-within>svg]:text-gold [&_form]:w-[min(40%,465px)] [&_form>div:first-child]:w-full"
    >
      <div data-tauri-drag-region className="flex min-w-0 flex-1 basis-0 items-center self-stretch">
        <IconButton
          icon={ChevronLeft}
          size="lg"
          className="ml-6"
          aria-label={t("chrome.back")}
          title={t("shell.backHint")}
          onClick={nav.back}
          disabled={!nav.canGoBack}
        />
        <IconButton
          icon={ChevronRight}
          size="lg"
          aria-label={t("chrome.forward")}
          title={t("shell.forwardHint")}
          onClick={nav.forward}
          disabled={!nav.canGoForward}
        />
        {destination && (
          <span
            data-tauri-drag-region
            className="mx-3 truncate @max-[620px]:hidden text-(length:--fs-13) font-(weight:--fw-500) text-text-2"
          >
            {t(destinationLabel[destination])}
          </span>
        )}
      </div>
      <SpotlightSearch
        text={text}
        setText={setText}
        shortcut={platform === "macos" ? "⌘ F" : "Ctrl F"}
        fieldAttributes={{ [LIBRARY_SEARCH_ATTRIBUTE]: "" }}
        openLibrary={open}
        onClear={() => {
          setText("");
          if (urlQuery !== "") open("");
        }}
      />
      <div
        data-tauri-drag-region
        className="flex min-w-fit flex-1 basis-0 items-center justify-end self-stretch gap-1"
      >
        <CommandPalette platform={platform} />
        {!isServer() && (platform === "windows" || platform === "linux") ? (
          <CaptionButtons fullHeight windowApi={windowApi} maximized={maximized} />
        ) : null}
      </div>
    </header>
  );
}
