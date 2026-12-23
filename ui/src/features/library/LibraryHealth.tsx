import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlignLeft,
  Captions,
  Check,
  ChevronRight,
  CircleHelp,
  Copy,
  FileQuestion,
  Film,
  Image,
  Images,
  RefreshCw,
  ScanSearch,
  Stamp,
  Tv,
  Type,
} from "lucide-react";
import { useState } from "react";
import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Dialog } from "../../components/Dialog";
import { Icon } from "../../components/Icon";
import { t } from "../../i18n/catalog";
import { cx } from "../../lib/cx";
import { useFormat } from "../../i18n/useFormat";
import { ruleFor } from "./filterGroups";
import { currentLibraryBackend } from "./libraryBackend";
import type { LibraryKind, LibraryQuery } from "./libraryBackend";
import { FIX_FACETS, filterChips, problemChips, useLibraryStore } from "./libraryStore";
import type { FixChoice, LibraryFilters } from "./libraryStore";

type Scope = Exclude<LibraryKind, "collections">;
const fixes = ["poster", "fanart", "clearlogo", "plot", "title"] as const;
const missingSubs = [[ruleFor("missing_subtitles")]];

// Cache only check IDs and counts. Labels follow the current language even when a review is reused.
const checks = {
  missing: ["library.problems.missing", FileQuestion, "files"],
  "not-matched": ["library.problems.notMatched", ScanSearch, "files"],
  uncertain: ["library.health.review", CircleHelp, "files"],
  copies: ["copies.chip", Copy, "files"],
  poster: ["library.fix.poster", Image, "artwork"],
  fanart: ["library.fix.fanart", Images, "artwork"],
  clearlogo: ["library.fix.clearlogo", Stamp, "artwork"],
  plot: ["library.fix.plot", AlignLeft, "details"],
  title: ["library.fix.title", Type, "details"],
  subtitles: ["library.health.subs", Captions, "details"],
} as const;

interface Review {
  id: keyof typeof checks;
  count: number;
  filters: Partial<LibraryFilters>;
}

async function inspect(kind: Scope): Promise<{ total: number; issues: Review[] }> {
  const backend = currentLibraryBackend();
  const base: LibraryQuery = { kind, filters: [], search: "", sort: [] };
  const count = async (change: Partial<LibraryQuery>) =>
    (await backend.window({ ...base, ...change }, 0, 1)).total;
  // Only ask for one row for a count. Limit simultaneous requests to the two facet summaries.
  const total = await count({});
  if (!total) return { total, issues: [] };
  const issues: Review[] = [];
  for (const key of ["missing", "not-matched", "uncertain"] as const) {
    issues.push({
      id: key,
      count: await count({ filters: problemChips(key) }),
      filters: { problems: key },
    });
  }
  if (kind === "movies") {
    const filter: LibraryFilters = {
      stage: "all",
      drive: null,
      quality: "any",
      copies: true,
      problems: "any",
      fix: [],
    };
    issues.push({
      id: "copies",
      count: await count({ filters: filterChips(filter) }),
      filters: { copies: true },
    });
  }
  if (!backend.facetValues) throw new Error("No filter catalogue");
  const [art, metadata] = await Promise.all([
    backend.facetValues(base, "missing_artwork"),
    backend.facetValues(base, "missing_metadata"),
  ]);
  function missing(key: FixChoice) {
    const { id, value } = FIX_FACETS[key];
    const rows = id === "missing_artwork" ? art : metadata;
    return rows.find((row) => row.value.toLowerCase() === value.toLowerCase())?.count ?? 0;
  }
  for (const key of fixes) issues.push({ id: key, count: missing(key), filters: { fix: [key] } });
  issues.push({
    id: "subtitles",
    count: await count({ groups: missingSubs }),
    filters: { groups: missingSubs },
  });
  return { total, issues };
}

function HealthChecks({
  issues,
  busy,
  choose,
}: {
  issues: Review[];
  busy: boolean;
  choose: (filters: Partial<LibraryFilters>) => void;
}) {
  const format = useFormat();
  return (
    <div
      className="max-h-[clamp(9rem,100dvh-15rem,28rem)] overflow-y-auto rounded-(--r-10) border border-solid border-line-section bg-surface-card max-sm:max-h-[clamp(9rem,100dvh-19rem,32rem)]"
      aria-busy={busy}
    >
      {(["files", "artwork", "details"] as const).map((group) => {
        const title = t(`library.health.${group}`);
        return (
          <div
            key={group}
            role="group"
            aria-label={title}
            className="border-t border-solid border-line-section p-1 first:border-t-0"
          >
            <h3 className="type-section-label m-0 px-2.5 pt-1.5 pb-1">{title}</h3>
            {issues
              .filter(({ id }) => checks[id][2] === group)
              .map((issue) => {
                const [key, icon] = checks[issue.id];
                const label = t(key);
                const count = format.number(issue.count);
                const clear = issue.count === 0;
                const warning = !clear && issue.id === "missing";
                return (
                  <button
                    type="button"
                    key={issue.id}
                    aria-label={`${label} ${count}`}
                    disabled={clear || busy}
                    onClick={() => choose(issue.filters)}
                    className="cv-hoverable flex min-h-[max(32px,var(--h-menu-item))] w-full items-center gap-2.5 rounded-(--r-6) px-2.5 py-1 text-left enabled:hover:bg-surface-active enabled:active:bg-surface-pressed disabled:text-text-muted"
                  >
                    <Icon
                      icon={icon}
                      className={cx("shrink-0", warning ? "text-warn" : "text-text-muted")}
                    />
                    <span className="min-w-0 grow [overflow-wrap:anywhere]">{label}</span>
                    <span className={cx("type-body-strong tabular-nums", warning && "text-warn")}>
                      {count}
                    </span>
                    <Icon
                      icon={clear ? Check : ChevronRight}
                      size={14}
                      className={cx("shrink-0", clear ? "text-ok" : "text-text-muted")}
                    />
                  </button>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}

export function LibraryHealth({ kind, clearText }: { kind: Scope; clearText: () => void }) {
  const [open, setOpen] = useState(false);
  const format = useFormat();
  const type = kind === "shows" ? "tv" : "movies";
  const result = useQuery({
    queryKey: ["library", "health", kind],
    queryFn: () => inspect(kind),
    enabled: open,
    retry: false,
    staleTime: 30000,
  });
  function choose(filters: Partial<LibraryFilters>) {
    const store = useLibraryStore.getState();
    store.clearFilters(type);
    store.setFilters(type, filters);
    clearText();
    setOpen(false);
  }
  const title = t("library.health.title");
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title={title}
      trigger={
        <Chip icon={Activity} active={open} aria-label={title} title={title}>
          <span className="@min-[640px]/pane:@max-[1300px]/pane:hidden">{title}</span>
        </Chip>
      }
      description={t("library.health.scope")}
      footer={
        <Button icon={RefreshCw} disabled={result.isFetching} onClick={() => void result.refetch()}>
          {t("library.health.refresh")}
        </Button>
      }
    >
      {result.isError ? (
        <p role="alert" className="type-body m-0 text-danger">
          {t("library.health.error")}
        </p>
      ) : !result.data ? (
        <p role="status" className="type-body m-0 text-text-2">
          {t("library.health.loading")}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <div className="type-body-strong flex items-center gap-2">
            <Icon icon={kind === "movies" ? Film : Tv} className="text-text-2" />
            <span>{t(`library.type.${type}`)}</span>
            <span className="ml-auto tabular-nums">{format.number(result.data.total)}</span>
          </div>
          {!result.data.total ? (
            <p className="type-body m-0 text-text-2">{t("library.health.empty")}</p>
          ) : (
            <HealthChecks issues={result.data.issues} busy={result.isFetching} choose={choose} />
          )}
        </div>
      )}
    </Dialog>
  );
}
