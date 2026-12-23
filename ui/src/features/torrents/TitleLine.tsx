import { X } from "lucide-react";
import type { ReactNode } from "react";

import { IconButton } from "../../components/IconButton";
import { t } from "../../i18n/catalog";
import { cx } from "../../lib/cx";

interface TitleLineProps {
  /** "Dune: Part Two (2024)". */
  name: string;
  scope?: string;
  kind: "movie" | "show";
  /** Takes the title away: the results go and the field is ready for another. */
  onChange: () => void;
  /** In the owned-copy card the picked title doubles as the library link. */
  linkedTitle?: ReactNode;
}

/**
 * "Releases for [Dune: Part Two (2024) · Movie ×]" above the results: the title the person picked
 * from the suggestions, as a chip with an × to change it (spec `torrent-search` "Matched title
 * line"). The line is left out while no title is picked.
 */
export function TitleLine({ name, kind, onChange, linkedTitle, scope }: TitleLineProps) {
  if (name === "") return null;
  return (
    <div className="flex min-h-(--h-btn) min-w-0 items-center gap-2 text-(length:--fs-12) text-text-muted">
      <span className={linkedTitle ? "sr-only" : "@max-[640px]/pane:sr-only"}>
        {t("torrentsPage.match.for")}
      </span>
      <span
        data-testid="picked-title"
        className={cx(
          "inline-flex min-h-(--h-btn-sm) max-w-full min-w-0 items-center gap-2 rounded-(--r-6) text-text",
          !linkedTitle && "bg-surface-card pl-2",
        )}
      >
        <span
          title={name}
          className={cx(
            "min-w-0 truncate font-(weight:--fw-600)",
            linkedTitle
              ? "text-(length:--fs-20) @max-[640px]/pane:text-(length:--fs-16)"
              : "text-(length:--fs-14)",
          )}
        >
          {linkedTitle ?? name}
        </span>
        {scope && <span className="shrink-0 font-mono text-text-2">{scope}</span>}
        <span className="shrink-0 text-text-muted @max-[480px]/pane:sr-only">
          · {t(kind === "show" ? "torrents.title.show" : "torrents.title.movie")}
        </span>
        <IconButton
          aria-label={t("torrentsPage.match.change")}
          icon={X}
          size="sm"
          onClick={onChange}
        />
      </span>
    </div>
  );
}
