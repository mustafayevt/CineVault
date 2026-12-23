import { useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";

import { t } from "../../i18n/catalog";
import { useInterfaceLanguage } from "../../i18n/language";
import { isServer } from "../../lib/transport";
import { BackupsSection } from "../backups/BackupsSection";
import { AppearanceSection } from "./AppearanceSection";
import { BrowserAccessSection } from "./BrowserAccessSection";
import { DeletedFilesSection } from "./DeletedFilesSection";
import { FoldersSection } from "./FoldersSection";
import { NamingSection } from "./NamingSection";
import { ProvidersSection } from "./ProvidersSection";
import { ServerSection } from "./ServerSection";
import { SettingsNav } from "./SettingsNav";
import { TorrentSourcesSection } from "./TorrentSourcesSection";
import { UpdatesSection } from "./UpdatesSection";

interface SectionDef {
  id: string;
  label: () => string;
  Body: ComponentType;
}

/** The sections in page order; the index follows this list. */
const BASE_SECTIONS: readonly SectionDef[] = [
  { id: "providers", label: () => t("settingsPage.providers.title"), Body: ProvidersSection },
  { id: "naming", label: () => t("settingsPage.naming.title"), Body: NamingSection },
  { id: "folders", label: () => t("settingsPage.folders.title"), Body: FoldersSection },
  {
    id: "deleted-files",
    label: () => t("settingsPage.deleted.title"),
    Body: DeletedFilesSection,
  },
  { id: "torrents", label: () => t("settingsPage.torrents.title"), Body: TorrentSourcesSection },
  { id: "backups", label: () => t("backups.title"), Body: BackupsSection },
  { id: "appearance", label: () => t("settingsPage.appearance.title"), Body: AppearanceSection },
  { id: "updates", label: () => t("settingsPage.updates.title"), Body: UpdatesSection },
];

/**
 * The Server section exists only when the page is served to a browser; Browser access only in the
 * desktop app (and the development page), where the person is at the computer that serves.
 */
const SECTIONS: readonly SectionDef[] = isServer()
  ? [
      ...BASE_SECTIONS,
      { id: "server", label: () => t("settingsPage.server.title"), Body: ServerSection },
    ]
  : [
      ...BASE_SECTIONS.slice(0, -1),
      {
        id: "browser-access",
        label: () => t("settingsPage.browserAccess.title"),
        Body: BrowserAccessSection,
      },
      ...BASE_SECTIONS.slice(-1),
    ];

/** Older addresses (`?section=library`) and the ids of the old groups, by their new section. */
const ALIASES: Readonly<Record<string, string>> = {
  library: "folders",
  general: "appearance",
};

/** The section a `?section=` value names, or `null`. */
function sectionOf(value: string | undefined): string | null {
  if (value === undefined) return null;
  const id = ALIASES[value] ?? value;
  return SECTIONS.some((section) => section.id === id) ? id : null;
}

/** The distance from the scroller's top at which a section counts as the one being read. */
const READING_LINE = 48;
/** How long the index ignores the scroll after a click, while the page scrolls to the section. */
const PIN_MS = 700;

/**
 * The Settings page (`/settings`): one scrolling page of sections with a flat
 * index at its left. Changes apply at once; there is no Save. `?section=<id>` opens the page at
 * that section, as the Rename page's "Edit in Settings" does.
 */
export function SettingsPage() {
  useInterfaceLanguage((state) => state.language);
  const { section: wanted } = useSearch({ strict: false }) as { section?: string };
  const [active, setActive] = useState<string>(sectionOf(wanted) ?? SECTIONS[0]?.id ?? "");
  const scroller = useRef<HTMLDivElement>(null);
  const pinnedUntil = useRef(0);
  const followLink = useRef(false);

  const scrollTo = useCallback((id: string, instant: boolean) => {
    const el = scroller.current;
    const target = el?.querySelector<HTMLElement>(`[data-settings-section="${id}"]`);
    if (el === null || el === undefined || target === null || target === undefined) return;
    pinnedUntil.current = Date.now() + PIN_MS;
    setActive(id);
    if (!instant) target.focus({ preventScroll: true });
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Only the content pane scrolls, and no further than its content goes: `scrollIntoView` would
    // also scroll the app's outer containers when the last sections cannot reach the top, moving
    // the index off screen and leaving blank space below the last card.
    const offset = target.getBoundingClientRect().top - el.getBoundingClientRect().top;
    const top = Math.min(el.scrollTop + offset, el.scrollHeight - el.clientHeight);
    el.scrollTo?.({ top: Math.max(0, top), behavior: instant || reduced ? "auto" : "smooth" });
  }, []);

  useEffect(() => {
    const id = sectionOf(wanted);
    const body = scroller.current?.firstElementChild;
    if (id === null || !body) return;
    // Loading providers, drives and backups changes the height above a deep link.
    // Keep the requested section in view until the first deliberate interaction.
    followLink.current = true;
    scrollTo(id, true);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followLink.current) scrollTo(id, true);
      else observer.disconnect();
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, [wanted, scrollTo]);

  const stopFollowing = () => {
    followLink.current = false;
    pinnedUntil.current = 0;
  };

  const onScroll = () => {
    const el = scroller.current;
    if (el === null || Date.now() < pinnedUntil.current) return;
    const top = el.getBoundingClientRect().top;
    let current = SECTIONS[0]?.id ?? "";
    for (const section of SECTIONS) {
      const node = el.querySelector<HTMLElement>(`[data-settings-section="${section.id}"]`);
      if (node !== null && node.getBoundingClientRect().top - top <= READING_LINE) {
        current = section.id;
      }
    }
    // The last sections are short: at the bottom of the page the last one is the one being read.
    if (el.scrollTop > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
      current = SECTIONS[SECTIONS.length - 1]?.id ?? current;
    }
    setActive(current);
  };

  return (
    <section
      aria-label={t("settingsPage.region")}
      className="relative flex h-full min-h-0 @max-[640px]/pane:flex-col"
    >
      <h1 className="sr-only">{t("settingsPage.region")}</h1>
      <SettingsNav
        entries={SECTIONS.map((section) => ({ id: section.id, label: section.label() }))}
        active={active}
        onSelect={(id) => {
          stopFollowing();
          scrollTo(id, false);
        }}
      />
      <div
        ref={scroller}
        onScroll={onScroll}
        onWheel={stopFollowing}
        onPointerDown={stopFollowing}
        onKeyDownCapture={stopFollowing}
        onTouchStart={stopFollowing}
        className="min-w-0 flex-1 overflow-y-auto"
      >
        <div className="flex max-w-[860px] flex-col gap-[26px] px-6 py-6 @max-[640px]/pane:px-4 @max-[640px]/pane:py-4">
          {SECTIONS.map(({ id, Body }) => (
            <Body key={id} />
          ))}
        </div>
      </div>
    </section>
  );
}
