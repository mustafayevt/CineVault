import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Command, Search } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "../../components/Dialog";
import { Field } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { t } from "../../i18n/catalog";
import { useInterfaceLanguage } from "../../i18n/language";
import { useShellStore } from "../../stores/shell";
import { useSavedViews, viewSearch } from "../library/savedViews";
import { useMetadataOnly } from "../settings/metadataOnly";
import { commandSearchText } from "./commandSearch";
import type { Platform } from "./platform";

interface Action {
  label: string;
  run: () => void;
  group?: string;
}

function useCommands(): Action[] {
  const navigate = useNavigate();
  const metadataOnly = useMetadataOnly();
  const theme = useShellStore((state) => state.theme);
  const pins = useSavedViews().filter((view) => view.pinned);
  const settings = t("shell.page.settings");
  return [
    { label: t("shell.page.library"), run: () => void navigate({ to: "/library" }) },
    ...(["movies", "tv", "collections"] as const).map((type) => ({
      label: t(`library.type.${type}`),
      group: t("shell.page.library"),
      run: () => void navigate({ to: "/library", search: { type } }),
    })),
    ...pins.map((view) => ({
      label: view.name,
      group: t(`library.type.${view.type}`),
      run: () => void navigate({ to: "/library", search: viewSearch(view) }),
    })),
    { label: t("shell.page.scrape"), run: () => void navigate({ to: "/scrape" }) },
    ...(metadataOnly
      ? []
      : [{ label: t("shell.page.rename"), run: () => void navigate({ to: "/rename" }) }]),
    { label: t("gaps.title"), run: () => void navigate({ to: "/gaps" }) },
    { label: t("shell.page.drives"), run: () => void navigate({ to: "/drives" }) },
    { label: t("shell.page.torrents"), run: () => void navigate({ to: "/torrents" }) },
    {
      label: t("wishlist.switch.wishlist"),
      group: t("shell.page.torrents"),
      run: () => void navigate({ to: "/torrents/wishlist" }),
    },
    { label: t("activity.nav"), run: () => void navigate({ to: "/activity" }) },
    { label: t("activity.history"), run: () => void navigate({ to: "/history" }) },
    { label: settings, run: () => void navigate({ to: "/settings" }) },
    ...(["providers", "folders", "appearance", "backups", "torrents", "updates"] as const).map(
      (section) => ({
        label: section === "backups" ? t("backups.title") : t(`settingsPage.${section}.title`),
        group: settings,
        run: () => void navigate({ to: "/settings", search: { section } }),
      }),
    ),
    {
      label: theme === "dark" ? t("shell.theme.toLight") : t("shell.theme.toDark"),
      run: () => useShellStore.getState().toggleTheme(),
    },
  ];
}

export function CommandPalette({ platform, compact }: { platform: Platform; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const list = useId();
  const title = t("shell.commands.title");
  const search = t("shell.commands.search");
  const mac = platform === "macos";
  const language = useInterfaceLanguage((state) => state.language);
  const normalize = (text: string) => commandSearchText(text, language);
  const words = normalize(query).trim().split(/\s+/);
  const matches = useCommands().filter(({ label, group }) => {
    const haystack = normalize(label + " " + (group ?? ""));
    return words.every((word) => haystack.includes(word));
  });
  const selected = index < matches.length ? index : 0;
  const option = (i: number) => list + "-" + i;

  function show() {
    previous.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery("");
    setIndex(0);
    setOpen(true);
  }

  function dismiss() {
    setOpen(false);
    const target = previous.current;
    requestAnimationFrame(() => target?.focus({ preventScroll: true }));
  }

  function choose(action: Action) {
    setOpen(false);
    action.run();
  }

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.shiftKey ||
        event.altKey ||
        event.key.toLowerCase() !== "k" ||
        event.metaKey !== mac ||
        event.ctrlKey === mac
      )
        return;
      event.preventDefault();
      if (
        event.repeat ||
        document.querySelector('[role="dialog"],[role="alertdialog"],[role="menu"]')
      )
        return;
      show();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mac]);

  useEffect(() => {
    if (open)
      document.getElementById(list + "-" + selected)?.scrollIntoView?.({ block: "nearest" });
  }, [list, open, selected, query]);

  return (
    <>
      <IconButton
        icon={Command}
        aria-label={title}
        title={title + " · " + (mac ? "⌘ K" : "Ctrl K")}
        aria-keyshortcuts={mac ? "Meta+K" : "Control+K"}
        aria-haspopup="dialog"
        size={compact ? "lg" : "md"}
        className="mx-1 self-center"
        onClick={show}
      />
      <Dialog
        open={open}
        onOpenChange={(next) => (next ? show() : dismiss())}
        title={title}
        initialFocus={field}
      >
        <Field
          icon={Search}
          ref={field}
          placeholder={search}
          aria-label={search}
          value={query}
          role="combobox"
          autoComplete="off"
          aria-autocomplete="list"
          aria-expanded
          aria-controls={list}
          aria-activedescendant={matches.length ? option(selected) : undefined}
          onChange={(event) => {
            setQuery(event.target.value);
            setIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || !matches.length) return;
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              setIndex(
                (selected + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length,
              );
            } else if (event.key === "Enter") {
              event.preventDefault();
              const action = matches[selected];
              if (action) choose(action);
            }
          }}
        />
        <div
          role="listbox"
          id={list}
          aria-label={title}
          className="flex max-h-[46vh] flex-col gap-0.5 overflow-y-auto"
        >
          {matches.map((action, i) => (
            <button
              type="button"
              role="option"
              id={option(i)}
              key={i}
              tabIndex={-1}
              aria-selected={selected === i}
              onClick={() => choose(action)}
              className="flex min-h-[max(36px,var(--h-menu-item))] shrink-0 items-center gap-2 rounded-(--r-6) px-3 text-left hover:bg-surface-card aria-selected:bg-surface-active"
            >
              <span className="grow truncate">{action.label}</span>
              {action.group && (
                <span className="type-small truncate text-text-2">{action.group}</span>
              )}
              {selected === i && <Icon icon={ArrowRight} size={14} />}
            </button>
          ))}
        </div>
        {!matches.length && <p role="status">{t("shell.commands.empty")}</p>}
      </Dialog>
    </>
  );
}
