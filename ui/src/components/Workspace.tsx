import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

import { cx } from "../lib/cx";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Skeleton } from "./Skeleton";

/** Preserve the same control baseline and edge inset above lists, previews and pickers. */
export function WorkspaceToolbar({
  children,
  wrap = false,
  className,
}: {
  children: ReactNode;
  /** Multi-group toolbars may flow onto a second line instead of clipping an action. */
  wrap?: boolean;
  className?: string;
}) {
  return (
    <div
      data-workspace-toolbar=""
      className={cx(
        "relative flex min-h-12 shrink-0 items-center gap-2.5 px-(--inset) @max-[640px]/pane:px-4",
        wrap && "flex-wrap gap-y-1.5 py-1 @max-[640px]/pane:py-2",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-(--inset) bottom-0 h-px bg-line-section @max-[640px]/pane:inset-x-4"
      />
      {children}
    </div>
  );
}

/** Give a full workspace and a list inside it distinct, consistent heading levels. */
export function WorkspaceEmpty({
  heading,
  description,
  icon,
  inline = false,
  children,
  className,
}: {
  heading: string;
  description: string;
  icon?: LucideIcon;
  inline?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cx(
        "flex min-w-0 flex-col [overflow-wrap:anywhere]",
        inline
          ? "items-start gap-2 py-6"
          : "flex-1 items-center justify-center gap-3 px-(--inset) py-6 text-center @max-[640px]/pane:px-4",
        className,
      )}
    >
      {icon && <Icon icon={icon} size={24} className="text-text-muted" />}
      <h2 className={cx("m-0 text-text", inline ? "type-card-title" : "type-subhead")}>
        {heading}
      </h2>
      <p className="type-body m-0 max-w-[48ch] text-text-2">{description}</p>
      {children}
    </div>
  );
}

/** Recover in place. Long provider messages and paths must stay inside the pane. */
export function WorkspaceError({
  message,
  retry,
  onRetry,
  inset = true,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
  inset?: boolean;
}) {
  return (
    <div
      role="alert"
      className={cx(
        "flex min-w-0 flex-col items-start gap-2 py-4",
        inset && "px-(--inset) @max-[640px]/pane:px-4",
      )}
    >
      <p className="type-body m-0 max-w-full text-danger [overflow-wrap:anywhere]">{message}</p>
      <Button onClick={onRetry}>{retry}</Button>
    </div>
  );
}

/** Match the expected list density. Skeleton handles the delay and reduced motion. */
export function WorkspaceLoading({
  label,
  rows,
  rowHeight,
  inset = true,
}: {
  label: string;
  rows: number;
  rowHeight?: string;
  inset?: boolean;
}) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className={cx(
        "flex min-w-0 flex-col pt-4",
        rowHeight && "gap-2",
        inset && "px-(--inset) @max-[640px]/pane:px-4",
      )}
    >
      {Array.from({ length: rows }, (_, index) =>
        rowHeight ? (
          <Skeleton key={index} shape="line" width="100%" height={rowHeight} />
        ) : (
          <Skeleton key={index} shape="row" />
        ),
      )}
    </div>
  );
}
