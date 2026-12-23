import { Link, useRouterState } from "@tanstack/react-router";
import {
  Download,
  HardDrive,
  History,
  LayoutGrid,
  ListChecks,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenLine,
  ScanSearch,
  Settings,
  Sun,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { BrandMark } from "../../components/BrandMark";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { NavItem } from "../../components/NavItem";
import { SectionLabel } from "../../components/SectionLabel";
import { Tooltip } from "../../components/Tooltip";
import { buttonBase, buttonLooks, iconButtonSizes } from "../../components/buttonStyles";
import { t } from "../../i18n/catalog";
import type { MessageKey } from "../../i18n/catalog";
import { cx } from "../../lib/cx";
import { selectSidebarCollapsed, useShellStore } from "../../stores/shell";
import { PinnedViews } from "../library/SavedViewsMenu";
import type { Platform } from "./platform";
import { useMetadataOnly } from "../settings/metadataOnly";
import { destinationLabel, destinationOf } from "./destinations";
import type { Destination } from "./destinations";
import { DriveMeters } from "./DriveMeters";
import { useNavCounts } from "./navCounts";
import { SidebarProgress } from "./SidebarProgress";
import { useNeedsAttention } from "../activity/attentionModel";
import { useSidebarDrives } from "./useSidebarDrives";

interface NavTarget {
  id: Exclude<Destination, "activity" | "settings">;
  icon: LucideIcon;
}

const SECTIONS: readonly { title?: MessageKey; items: readonly NavTarget[] }[] = [
  {
    items: [
      { id: "library", icon: LayoutGrid },
      { id: "torrents", icon: Download },
      { id: "drives", icon: HardDrive },
    ],
  },
  {
    title: "shell.organizer",
    items: [
      { id: "scrape", icon: ScanSearch },
      { id: "rename", icon: PenLine },
    ],
  },
  { title: "shell.smartViews", items: [{ id: "gaps", icon: ListChecks }] },
];

/** The selected workspace has an edge marker, visible even without colour. */
const destinationStyle = cx(
  "min-h-[39px] gap-3! rounded-(--r-10)! text-(length:--fs-14)!",
  "data-active:bg-gold-tint data-active:text-gold data-active:before:absolute data-active:before:left-0",
  "data-active:before:h-[18px] data-active:before:w-[3px] data-active:before:rounded-(--r-pill) data-active:before:bg-gold",
  "[&_[data-tone]]:bg-transparent [&_[data-tone]]:px-0 [&_[data-tone]]:text-(length:--fs-12)",
  "[&_[data-tone=default]]:text-text-muted data-active:[&_[data-tone=default]]:text-gold",
);
const rowIconBase = cx(buttonBase, iconButtonSizes.lg, "[&_svg]:size-[18px]");
const rowIcon = cx(rowIconBase, buttonLooks.ghost);
const rowIconActive = cx(rowIconBase, "bg-gold-tint text-gold hover:text-gold");

function ActivityLink({ active, collapsed }: { active: boolean; collapsed: boolean }) {
  const attention = useNeedsAttention().length;
  const label = attention
    ? t("activity.nav.attention", { count: attention })
    : t(destinationLabel.activity);
  return (
    <Tooltip content={label} side={collapsed ? "right" : "top"}>
      <Link
        to="/activity"
        aria-label={label}
        aria-current={active ? "page" : undefined}
        data-warn={attention > 0 ? "true" : undefined}
        className={cx(
          "relative",
          active
            ? rowIconActive
            : cx(rowIcon, "hover:bg-surface-active hover:text-text active:bg-surface-pressed"),
        )}
      >
        <Icon icon={History} size={18} />
        {attention > 0 ? (
          <span
            aria-hidden="true"
            className="absolute top-1 right-1 size-2 rounded-full bg-warn-bar ring-2 ring-surface-floating"
          />
        ) : null}
      </Link>
    </Tooltip>
  );
}

interface SidebarPanelProps {
  platform: Platform;
  /** The compact layout's drawer always shows full labels and has no collapse toggle. */
  variant?: "panel" | "drawer";
}

/**
 * The desktop panel and compact drawer share all destinations. The drive meters and footer
 * settle at the bottom when space allows. Only destinations and storage scroll on short
 * screens so that Settings and running work remain reachable.
 */
export function SidebarPanel({ platform, variant = "panel" }: SidebarPanelProps) {
  const counts = useNavCounts();
  const drives = useSidebarDrives();
  const drawer = variant === "drawer";
  const railChoice = useShellStore(selectSidebarCollapsed);
  const collapsed = !drawer && railChoice;
  const toggleSidebar = useShellStore((state) => state.toggleSidebar);
  const theme = useShellStore((state) => state.theme);
  const toggleTheme = useShellStore((state) => state.toggleTheme);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const active = destinationOf(pathname);
  // The traffic lights sit in the panel's top row only in the desktop window.
  const mac = platform === "macos" && !drawer;
  const lowDrives = drives.filter((drive) => drive.online && drive.low).length;
  // "Metadata only" renames nothing, so Rename has no page to offer.
  const metadataOnly = useMetadataOnly();
  const themeLabel = theme === "dark" ? t("shell.theme.toLight") : t("shell.theme.toDark");

  const countOf = (id: NavTarget["id"]): { count?: number | string; tone?: "warn" } => {
    if (id === "scrape" && counts.scrape > 0) return { count: counts.scrape };
    if (id === "rename" && counts.rename > 0) return { count: counts.rename };
    if (id === "torrents" && counts.torrents > 0) return { count: counts.torrents };
    if (id === "drives" && lowDrives > 0) {
      return { count: t("shell.drives.low", { count: lowDrives }), tone: "warn" };
    }
    return {};
  };

  return (
    <nav
      aria-label={t("shell.sidebar")}
      data-testid="sidebar-panel"
      data-collapsed={collapsed ? "true" : "false"}
      data-variant={variant}
      className={cx(
        "relative flex h-full shrink-0 flex-col overflow-hidden select-none",
        drawer
          ? "w-[272px] max-w-full rounded-(--r-14) border border-line-edge bg-surface-floating shadow-floating"
          : "border-r border-line-section bg-surface-floating",
        !drawer && (collapsed ? (mac ? "w-[76px]" : "w-[68px]") : "w-[224px]"),
        collapsed ? "px-2.5" : "px-3.5",
      )}
    >
      <div
        data-tauri-drag-region
        data-testid="sidebar-top-row"
        className={cx(
          "flex min-h-[65px] shrink-0 items-center gap-2",
          collapsed ? "justify-center" : "pr-1.5 pl-2.5",
          mac && "pt-8",
        )}
      >
        {collapsed ? null : (
          <BrandMark size={24} label="CineVault" className="pointer-events-none min-w-0" />
        )}
        {drawer ? null : (
          <IconButton
            icon={collapsed ? PanelLeftOpen : PanelLeftClose}
            aria-label={collapsed ? t("shell.expand") : t("shell.collapse")}
            aria-expanded={!collapsed}
            className={collapsed ? undefined : "ml-auto"}
            size="lg"
            onClick={toggleSidebar}
          />
        )}
      </div>
      <div
        className={cx(
          "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto pt-[11px]",
          collapsed ? "-mx-2.5 px-2.5" : "-mx-3.5 px-3.5",
        )}
      >
        {SECTIONS.map(({ title, items }) => (
          <div
            key={title ?? "main"}
            className={cx(title && (collapsed ? "mt-3 border-t border-line-section pt-3" : "mt-6"))}
          >
            {title && !collapsed ? (
              <SectionLabel className="mb-2! px-3 [&_h2]:tracking-[0.1em]">{t(title)}</SectionLabel>
            ) : null}
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
              {items.map(({ id, icon }) => {
                if (metadataOnly && id === "rename") return null;
                const { count, tone } = countOf(id);
                return (
                  <li key={id} className="flex justify-center">
                    <NavItem
                      as={Link}
                      className={cx(destinationStyle, collapsed ? "min-w-10" : "px-3!")}
                      to={`/${id}`}
                      icon={icon}
                      label={t(destinationLabel[id])}
                      active={active === id}
                      count={count}
                      countTone={tone}
                      collapsed={collapsed}
                    />
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
        {!collapsed && <PinnedViews />}

        <div className="min-h-6 grow" />
        <DriveMeters drives={drives} collapsed={collapsed} />
      </div>

      <div className="flex shrink-0 flex-col gap-3">
        <SidebarProgress collapsed={collapsed} />
        <div
          className={cx(
            "flex items-center gap-1 border-t border-line-section py-3",
            collapsed ? "flex-col" : "flex-wrap",
          )}
        >
          <NavItem
            as={Link}
            className={cx(
              destinationStyle,
              collapsed ? "min-w-10" : "w-auto! min-w-fit grow pr-1! pl-3!",
            )}
            to="/settings"
            icon={Settings}
            label={t(destinationLabel.settings)}
            active={active === "settings"}
            collapsed={collapsed}
          />
          <div className={cx("flex gap-1", collapsed ? "flex-col" : "ml-auto")}>
            <ActivityLink active={active === "activity"} collapsed={collapsed} />
            <Tooltip content={themeLabel} side={collapsed ? "right" : "top"}>
              <button
                type="button"
                aria-label={themeLabel}
                className={rowIcon}
                onClick={toggleTheme}
              >
                <Icon icon={theme === "dark" ? Sun : Moon} size={18} />
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </nav>
  );
}
