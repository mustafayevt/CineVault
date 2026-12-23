import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  BookmarkPlus,
  CalendarDays,
  CircleHelp,
  CheckCheck,
  ChevronRight,
  Film,
  RefreshCw,
  Search,
  Tv,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, IconButton } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { ProgressBar } from "../../components/ProgressBar";
import { SearchField } from "../../components/SearchField";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import {
  WorkspaceEmpty,
  WorkspaceError,
  WorkspaceLoading,
  WorkspaceToolbar,
} from "../../components/Workspace";
import { t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { cx } from "../../lib/cx";
import { LibraryPoster } from "../library/LibraryPoster";
import type { LibraryRowsWindow } from "../library/libraryBackend";
import type { PosterDto } from "../../bindings";
import { usePaneFit } from "../library/usePaneFit";
import { loadGaps } from "./gapBackend";
import { calendarDay, coverage, gapActions, identity, listing } from "./gapModel";
import type { Coverage, Entry, Listing, View } from "./gapModel";

const PAGE = 40;
function useToday() {
  const [today, setToday] = useState(() => calendarDay(new Date()));
  useEffect(() => {
    const check = () => setToday(calendarDay(new Date()));
    const timer = window.setInterval(check, 60_000);
    window.addEventListener("focus", check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, []);
  return today;
}

function GapItem({ row, entry, today }: { row: Coverage; entry: Entry; today: string }) {
  const format = useFormat();
  const navigate = useNavigate();
  const { search, wish } = gapActions(row, entry);
  const subject = [identity(entry), entry.title].filter(Boolean).join(" · ");
  const future = entry.date && entry.date > today;
  const aired =
    "season" in entry &&
    entry.airedNumber !== null &&
    entry.airedSeason !== null &&
    (entry.airedNumber !== entry.number || entry.airedSeason !== entry.season)
      ? identity({ ...entry, season: entry.airedSeason, number: entry.airedNumber })
      : null;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-solid border-line-section py-4">
      <div className="min-w-0 grow basis-36">
        <div className="type-body-strong flex flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
          {"season" in entry && <span className="tabular-nums text-gold">{identity(entry)}</span>}
          <span>{entry.title}</span>
        </div>
        <div className="type-small mt-1 flex flex-wrap gap-x-2 text-text-2">
          {future && <span className="text-gold">{t("gaps.upcoming")}</span>}
          {entry.date ? (
            <time dateTime={entry.date}>{format.date(entry.date, { timeZone: "UTC" })}</time>
          ) : (
            <span>{"year" in entry && entry.year > 0 ? entry.year : t("gaps.undated")}</span>
          )}
          {aired && <span>{t("gaps.aired", { number: aired })}</span>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1 items-center">
        {future && wish ? (
          <>
            <Button
              variant="ghost"
              icon={BookmarkPlus}
              aria-label={t("wishlist.add") + " · " + subject}
              onClick={() => void navigate({ href: wish })}
            >
              {t("wishlist.add")}
            </Button>
            <IconButton
              icon={Search}
              aria-label={t("library.collections.searchTorrents") + " · " + subject}
              onClick={() => void navigate({ href: search })}
            />
          </>
        ) : (
          <>
            <Button
              variant="ghost"
              icon={Search}
              aria-label={t("library.collections.searchTorrents") + " · " + subject}
              onClick={() => void navigate({ href: search })}
            >
              {t("library.collections.searchTorrents")}
            </Button>
            {wish && (
              <IconButton
                icon={BookmarkPlus}
                aria-label={t("wishlist.add") + " · " + subject}
                onClick={() => void navigate({ href: wish })}
              />
            )}
          </>
        )}
      </div>
      {!wish && (
        <span className="type-small text-text-muted">
          {t("season" in entry ? "gaps.unmapped" : "gaps.noFilmId")}
        </span>
      )}
    </li>
  );
}

function Inspector({
  item,
  today,
  back,
}: {
  item: Listing;
  today: string;
  back?: (() => void) | undefined;
}) {
  const { row, entries } = item;
  const missingShown = entries.filter((entry) => !entry.date || entry.date <= today).length;
  const [limit, setLimit] = useState(PAGE);
  const total = row.owned + row.gaps.length;
  const format = useFormat();
  const header = useRef<HTMLHeadingElement>(null);
  const separate = !!back;
  useEffect(() => {
    if (separate) header.current?.focus();
  }, [separate]);
  return (
    <aside
      aria-label={row.title}
      className="min-w-0 flex-1 overflow-y-auto bg-surface-card px-5 py-5 @min-[860px]/pane:my-4 @min-[860px]/pane:mr-(--inset) @min-[860px]/pane:rounded-(--r-14) @min-[860px]/pane:border @min-[860px]/pane:border-line-section @max-[640px]/pane:px-4"
    >
      {back && (
        <Button variant="ghost" className="mb-3" icon={ArrowLeft} onClick={back}>
          {t("gaps.back")}
        </Button>
      )}
      <div className="flex items-center gap-5 @max-[640px]/pane:gap-3">
        <div className="relative aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-(--r-6) @max-[640px]/pane:w-14">
          <LibraryPoster title={row.title} poster={row.poster} size="grid" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="type-section-label flex items-center gap-2">
            <Icon icon={row.kind === "shows" ? Tv : Film} size={14} />
            {t(row.kind === "shows" ? "library.type.tv" : "library.type.collections")}
          </div>
          <h2
            ref={header}
            tabIndex={-1}
            className="type-page-title mt-2 mb-3 [overflow-wrap:anywhere]"
          >
            {row.kind === "shows" ? (
              <Link
                to="/tv/$showId"
                params={{ showId: row.id }}
                title={t("gaps.open")}
                className="inline-flex items-center gap-2 text-text hover:text-gold"
              >
                {row.title}
                <Icon icon={ArrowUpRight} size={16} className="shrink-0 text-text-muted" />
              </Link>
            ) : (
              row.title
            )}
          </h2>
          <div className="type-small mb-2 flex flex-wrap justify-between gap-1 text-text-2">
            <span>
              {row.kind === "shows"
                ? t("tv.meta.episodes", { count: row.owned })
                : t("gaps.films", { count: row.owned })}
            </span>
            {row.known && (
              <span>
                {missingShown > 0 && missingShown < row.gaps.length
                  ? t("gaps.filtered", { shown: missingShown, total: row.gaps.length })
                  : t("show.season.missing", { count: row.gaps.length })}
              </span>
            )}
          </div>
          {row.known && total > 0 && (
            <ProgressBar label={t("gaps.owned")} percent={(row.owned * 100) / total} />
          )}
        </div>
      </div>
      <div className="mt-3 mb-1 flex flex-wrap items-center justify-between gap-2">
        {row.upcoming.length > 0 && (
          <span className="type-small text-text-2">
            {t("gaps.upcoming")} · {format.number(row.upcoming.length)}
          </span>
        )}
      </div>
      {!row.known && <p className="type-body text-text-2">{t("gaps.unknown")}</p>}
      {row.known && !entries.length && <p className="type-body text-text-2">{t("gaps.none")}</p>}
      <ul className="m-0 list-none p-0">
        {entries.slice(0, limit).map((entry, i) => (
          <GapItem key={i} entry={entry} row={row} today={today} />
        ))}
      </ul>
      {entries.length > limit && (
        <Button className="mt-3" onClick={() => setLimit(limit + PAGE)}>
          {t("gaps.more")}
        </Button>
      )}
    </aside>
  );
}

function CalendarStamp({ day }: { day: string }) {
  const format = useFormat();
  const date = new Date(day);
  const month = date.toLocaleDateString(format.locale, { month: "short", timeZone: "UTC" });
  return (
    <time
      dateTime={day}
      aria-label={format.date(day, { timeZone: "UTC" })}
      className="flex shrink-0 items-center gap-2"
    >
      <span aria-hidden className="type-small text-text-muted">
        {date.getUTCFullYear()}
      </span>
      <span
        aria-hidden
        className="flex min-w-12 flex-col items-center overflow-hidden rounded-(--r-6) border border-solid border-line-edge bg-surface-card"
      >
        <span className="type-small w-full bg-surface-active px-1 text-center text-gold">
          {month}
        </span>
        <span className="type-card-title tabular-nums">{format.number(date.getUTCDate())}</span>
      </span>
    </time>
  );
}
const columns =
  "grid grid-cols-[minmax(0,1fr)_repeat(3,minmax(68px,14%))_16px] items-center gap-2 px-3 text-right @max-[640px]/pane:grid-cols-[minmax(0,1fr)_minmax(66px,22%)_16px]";
const agenda = "grid grid-cols-[minmax(0,1fr)_auto_16px] items-center gap-2 px-3 text-right";
function GapList({
  items,
  view,
  pick,
  selected,
}: {
  items: Listing[];
  view: View;
  pick: (key: string) => void;
  selected: string | undefined;
}) {
  const [limit, setLimit] = useState(PAGE);
  const format = useFormat();
  const upcoming = view === "upcoming";
  const grid = upcoming ? agenda : columns;
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-(--inset) pt-3 pb-6 @max-[640px]/pane:px-2">
      <div className={cx(grid, "type-section-label mb-1 min-h-8")}>
        <span className="text-left">{t("library.column.title")}</span>
        {upcoming ? (
          <span>{t("gaps.date")}</span>
        ) : (
          <>
            <span className="@max-[640px]/pane:hidden">{t("gaps.seasons")}</span>
            <span className="@max-[640px]/pane:hidden">{t("gaps.owned")}</span>
            <span>{t("gaps.missing")}</span>
          </>
        )}
      </div>
      {items.slice(0, limit).map(({ row, key, release }) => {
        const show = row.kind === "shows";
        const count = show
          ? t("tv.meta.episodes", { count: row.owned })
          : t("gaps.films", { count: row.owned });
        const subtitle = release
          ? [identity(release), release.title].filter(Boolean).join(" · ")
          : [row.seasons === null ? null : t("tv.meta.seasons", { count: row.seasons }), count]
              .filter(Boolean)
              .join(" · ");
        return (
          <button
            type="button"
            key={key}
            aria-pressed={selected === key}
            onClick={() => pick(key)}
            className={cx(
              grid,
              "cv-hoverable mb-0.5 min-h-16 w-full rounded-(--r-10) py-2.5 tabular-nums hover:bg-surface-active",
              selected === key ? "bg-gold-tint" : "bg-transparent",
            )}
          >
            <span className="flex min-w-0 items-center gap-3 text-left">
              <span className="relative block aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-(--r-4) @max-[640px]/pane:w-7">
                <LibraryPoster title={row.title} poster={row.poster} size="list" />
              </span>
              <span className="flex min-w-0 flex-col">
                <span title={row.title} className="type-card-title truncate">
                  {row.title}
                </span>
                <span
                  className={cx(
                    "type-small truncate text-text-2",
                    !release && "@min-[640px]/pane:hidden",
                  )}
                >
                  {subtitle}
                </span>
                {!release && row.known && row.owned + row.gaps.length > 0 && (
                  <span
                    className="mt-1.5 hidden w-full max-w-44 @min-[640px]/pane:block"
                    aria-hidden
                  >
                    <span className="block h-[3px] overflow-hidden rounded-(--r-pill) bg-track">
                      <span
                        className={cx(
                          "block h-full rounded-(--r-pill)",
                          row.gaps.length ? "bg-gold" : "bg-text-muted",
                        )}
                        style={{ width: (100 * row.owned) / (row.owned + row.gaps.length) + "%" }}
                      />
                    </span>
                  </span>
                )}
              </span>
            </span>
            {release?.date ? (
              <CalendarStamp day={release.date} />
            ) : (
              <>
                <span className="type-num text-text-2 @max-[640px]/pane:hidden">
                  {row.seasons === null ? "—" : format.number(row.seasons)}
                </span>
                <span className="type-num @max-[640px]/pane:hidden">
                  {format.number(row.owned)}
                </span>
                <span
                  className={cx(
                    "type-body-strong",
                    row.gaps.length ? "text-gold" : "text-text-muted",
                  )}
                >
                  {row.known ? format.number(row.gaps.length) : "—"}
                </span>
              </>
            )}
            <Icon icon={ChevronRight} size={14} className="text-text-muted" />
          </button>
        );
      })}
      {items.length > limit && (
        <Button className="mt-3" onClick={() => setLimit(limit + PAGE)}>
          {t("gaps.more")}
        </Button>
      )}
      <p className="type-small mx-3 mt-4 text-text-muted">{t("gaps.hint")}</p>
    </div>
  );
}

export function GapsPage() {
  const pane = useRef<HTMLElement>(null);
  const compact = usePaneFit(pane) !== "wide";
  const today = useToday();
  const format = useFormat();
  const [view, setView] = useState<View>("missing");
  const [kind, setKind] = useState("both");
  const [text, setText] = useState("");
  const trigger = useRef<HTMLElement | null>(null);
  const [selected, select] = useState<string | null>(null);
  const result = useQuery({
    queryKey: ["library", "gaps"],
    queryFn: loadGaps,
    retry: false,
    staleTime: 0,
  });
  const client = useQueryClient();
  const rows = useMemo(() => {
    if (!result.data) return [];
    // Reuse known thumbnails. Never walk every drive just to populate a summary.
    const posters = new Map<string, PosterDto>();
    for (const kind of ["collections", "shows"]) {
      const pages = client.getQueriesData<LibraryRowsWindow>({
        queryKey: ["library", "rows", { kind }],
        stale: false,
      });
      for (const [, page] of pages) {
        for (const { card } of page?.items ?? []) {
          if (card.poster) posters.set(kind + "-" + card.id, card.poster);
        }
      }
    }
    return coverage(result.data, today, format.locale, posters);
  }, [client, result.data, today, format.locale]);
  const items = useMemo(() => listing(rows, view, kind, text), [rows, view, kind, text]);
  const unknown = !text && rows.some((row) => (kind === "both" || row.kind === kind) && !row.known);
  const active = items.find((i) => i.key === selected) ?? (compact ? undefined : items[0]);
  const detailOnly = compact && !!active;
  const title = t("gaps.title");
  function inspect(key: string) {
    if (compact && document.activeElement instanceof HTMLElement)
      trigger.current = document.activeElement;
    select(key);
  }
  function returnToList() {
    select(null);
    const button = trigger.current;
    if (button) window.requestAnimationFrame(() => button.focus());
    trigger.current = null;
  }
  return (
    <section ref={pane} aria-label={title} className="flex h-full min-h-0 flex-col">
      <WorkspaceToolbar wrap className="@min-[860px]/pane:min-h-16">
        <h1 className="type-page-title m-0 mr-auto">{title}</h1>
        {result.data && (
          <span className="type-small text-text-2 @max-[640px]/pane:hidden" role="status">
            {t("gaps.results", { count: items.length })}
          </span>
        )}
        {!result.isError && (
          <IconButton
            icon={RefreshCw}
            aria-label={t("gaps.reload")}
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
          />
        )}
      </WorkspaceToolbar>
      {!detailOnly && (
        <WorkspaceToolbar wrap className="py-2">
          <SegmentedControl<View>
            aria-label={title}
            value={view}
            onChange={(v) => {
              setView(v);
              select(null);
            }}
            options={(["missing", "upcoming", "all"] as const).map((value) => ({
              value,
              label: t(`gaps.${value}`),
            }))}
          />
          <Select
            aria-label={t("library.type.label")}
            className="min-w-36 @max-[640px]/pane:flex-1"
            value={kind}
            onValueChange={(value) => {
              setKind(value);
              select(null);
            }}
            options={[
              { value: "both", label: t("gaps.both") },
              { value: "shows", label: t("library.type.tv") },
              { value: "collections", label: t("library.type.collections") },
            ]}
          />
          <SearchField
            aria-label={t("gaps.filter")}
            placeholder={t("gaps.short")}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              select(null);
            }}
            onClear={() => setText("")}
            clearLabel={t("torrentsPage.clear")}
            className="ml-auto min-w-40 flex-1 @min-[860px]/pane:max-w-72"
          />
        </WorkspaceToolbar>
      )}
      {result.isError ? (
        <WorkspaceError
          message={t("gaps.error")}
          retry={t("library.health.refresh")}
          onRetry={() => void result.refetch()}
        />
      ) : !result.data ? (
        <WorkspaceLoading label={t("library.health.loading")} rows={6} />
      ) : !items.length ? (
        <WorkspaceEmpty
          icon={unknown ? CircleHelp : view === "upcoming" ? CalendarDays : CheckCheck}
          heading={t(
            text
              ? "gaps.noMatch"
              : unknown
                ? "gaps.unchecked"
                : !rows.length
                  ? "library.empty.title"
                  : view === "upcoming"
                    ? "gaps.later"
                    : "gaps.none",
          )}
          description={t(
            !rows.length ? "library.empty.body" : unknown ? "gaps.unknown" : "gaps.hint",
          )}
        >
          {(text || kind !== "both" || view !== "all") && rows.length > 0 && (
            <Button
              onClick={() => {
                setKind("both");
                setText("");
                setView("all");
                select(null);
              }}
            >
              {t(unknown ? "gaps.review" : "library.filtered.reset")}
            </Button>
          )}
        </WorkspaceEmpty>
      ) : (
        <div className="flex min-h-0 flex-1">
          <div
            className={cx(
              detailOnly ? "hidden" : "flex",
              "min-w-0",
              compact ? "flex-1" : "w-[59%]",
            )}
          >
            <GapList
              key={JSON.stringify([view, kind, text])}
              items={items}
              view={view}
              pick={inspect}
              selected={active?.key}
            />
          </div>
          {active && (
            <Inspector
              key={active.key}
              item={active}
              today={today}
              back={compact ? returnToList : undefined}
            />
          )}
        </div>
      )}
    </section>
  );
}
