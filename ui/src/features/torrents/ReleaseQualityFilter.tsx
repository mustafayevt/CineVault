import { useMemo } from "react";

import { Chip } from "../../components/Chip";
import type { QualityTier } from "../../components/QualityBadge";
import { t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { TIERS, tierCounts } from "./releaseSort";
import type { TorrentRelease } from "./torrentBackend";

type Choice = "all" | QualityTier;

interface ReleaseQualityFilterProps {
  releases: readonly TorrentRelease[];
  value: Choice;
  onChange: (quality: Choice) => void;
  disabled?: boolean;
  showCounts?: boolean;
}

/** Keep the same labels and feedback in Search and Latest. Count the rows before applying a tier. */
export function ReleaseQualityFilter({
  releases,
  value,
  onChange,
  disabled = false,
  showCounts = releases.length > 0,
}: ReleaseQualityFilterProps) {
  const format = useFormat();
  const counts = useMemo(() => tierCounts(releases), [releases]);
  return (
    <div
      role="group"
      aria-label={t("torrentsPage.chips")}
      data-quality-filter=""
      className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 @max-[375px]/pane:gap-1"
    >
      {(["all", ...TIERS] as const).map((tier) => (
        <Chip
          key={tier}
          active={value === tier}
          disabled={disabled}
          className="min-h-(--h-btn-lg) @max-[640px]/pane:min-h-(--h-btn) @max-[375px]/pane:gap-1 @max-[375px]/pane:px-1"
          {...(showCounts
            ? { count: format.number(tier === "all" ? releases.length : counts[tier]) }
            : {})}
          onClick={() => onChange(tier)}
        >
          {tier === "all" ? t("torrentsPage.chip.all") : tier}
        </Chip>
      ))}
    </div>
  );
}
