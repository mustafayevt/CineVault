import { Link, useRouterState } from "@tanstack/react-router";
import { HardDrive, Unplug } from "lucide-react";

import { Icon } from "../../components/Icon";
import { SectionLabel } from "../../components/SectionLabel";
import { SpaceBar } from "../../components/SpaceBar";
import { Tooltip } from "../../components/Tooltip";
import { t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { cx } from "../../lib/cx";
import { chosenDrive, validateDrivesSearch } from "../drives/drivesSearch";
import type { SidebarDrive } from "./useSidebarDrives";

interface DriveMetersProps {
  drives: readonly SidebarDrive[];
  collapsed: boolean;
}

/**
 * The Drives section of the sidebar (spec `drives` "Drives in the sidebar"):
 * each drive's name, its free space and a thin used-space bar, warning-coloured when the drive is
 * low and greyed with "Offline" when it is gone. Hovering shows "<name> · <free> free of <total>";
 * choosing a drive opens it on the Drives page, and while that page is open the chosen drive is
 * marked as the page being shown. Collapsed, each drive is a small meter.
 */
export function DriveMeters({ drives, collapsed }: DriveMetersProps) {
  const format = useFormat();
  // The drive the Drives page shows, by the same rule as the page; none on other pages.
  const shown = useRouterState({
    select: (state) =>
      state.location.pathname === "/drives"
        ? (chosenDrive(drives, validateDrivesSearch(state.location.search).drive)?.id ?? null)
        : null,
  });
  if (drives.length === 0) return null;
  return (
    <section aria-labelledby="sidebar-drives" className="mb-4 flex flex-col">
      {collapsed ? (
        <h2 id="sidebar-drives" className="sr-only">
          {t("shell.storage")}
        </h2>
      ) : (
        <SectionLabel as="h2" id="sidebar-drives" className="mb-2! px-3 [&_h2]:tracking-[0.1em]">
          {t("shell.storage")}
        </SectionLabel>
      )}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {drives.map((drive) => {
          const free = format.size(drive.freeBytes);
          const tip = drive.online
            ? t("shell.drives.tip", {
                name: drive.name,
                free,
                total: format.size(drive.totalBytes),
              })
            : t("shell.drives.offlineTip", { name: drive.name });
          const note = drive.online ? t("shell.drives.free", { free }) : t("shell.drives.offline");
          const used = drive.totalBytes > 0 ? 1 - drive.freeBytes / drive.totalBytes : 0;
          const state = !drive.online ? "offline" : drive.low ? "low" : "normal";
          const selected = drive.id === shown;
          return (
            <li key={drive.id}>
              <Tooltip content={tip} side={collapsed ? "right" : "top"}>
                <Link
                  to="/drives"
                  search={{ drive: drive.id }}
                  aria-label={collapsed ? tip : undefined}
                  aria-current={selected ? "page" : undefined}
                  data-drive={drive.id}
                  data-state={state}
                  className={cx(
                    "cv-hoverable flex min-h-(--h-nav) rounded-(--r-10) py-2 no-underline",
                    selected
                      ? "bg-surface-active"
                      : "hover:bg-surface-floating-hover active:bg-surface-pressed",
                    collapsed
                      ? "flex-col items-center justify-center gap-1 px-2"
                      : "items-start gap-2.5 px-3",
                    drive.online ? "text-text-2" : "text-text-disabled",
                  )}
                >
                  <Icon
                    icon={drive.online ? HardDrive : Unplug}
                    size={16}
                    className={cx(
                      "shrink-0",
                      !collapsed && "mt-0.5",
                      drive.online && drive.low && "text-warn",
                    )}
                  />
                  <div className="flex min-w-0 flex-col gap-1.5 self-stretch grow">
                    {collapsed ? null : (
                      <span className="flex flex-wrap items-baseline justify-between gap-x-1 text-(length:--fs-13) leading-5">
                        <span className="min-w-0 truncate font-(weight:--fw-500)">
                          {drive.name}
                        </span>
                        <span
                          className={cx(
                            "text-(length:--fs-11) tabular-nums",
                            !drive.online
                              ? "text-text-disabled"
                              : drive.low
                                ? "text-warn"
                                : "text-text-muted",
                          )}
                        >
                          {note}
                        </span>
                      </span>
                    )}
                    <SpaceBar className="h-1!" used={used} label={tip} state={state} />
                  </div>
                </Link>
              </Tooltip>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
