import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { Check, FolderOpen, Play, ScanSearch, TriangleAlert } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { Button } from "../../components/Button";
import { Icon } from "../../components/Icon";
import { PathText } from "../../components/PathText";
import { PlaceholderStill } from "../../components/PlaceholderPoster";
import { hasMessage, t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { SubtitleLink } from "../subtitles/SubtitlePage";
import { DetailImage } from "../detail/DetailImage";
import { DetailRequestError } from "../detail/detailBackend";
import { runtimeLabel } from "../detail/detailFormat";
import { mediaRows } from "../detail/mediaModel";
import { joinPath, useOpenFolder } from "../detail/useOpenFolder";
import { MovieTags } from "../movie/MovieTags";
import { NfoPanel } from "../movie/NfoPanel";
import { TechnicalDetails } from "../movie/TechnicalDetails";
import { runNfoAction, selectionScope } from "../nfo/nfoActions";
import { notify } from "../notifications/notificationStore";
import { playTitle } from "../playback/usePlay";
import { idMap } from "../ratings/ratingLinks";
import { RatingStrip } from "../title/RatingStrip";
import { showToast } from "../toasts/toastStore";
import { EpisodeRead } from "../tv/EpisodeRead";
import { currentTvBackend } from "../tv/tvBackend";
import type { EpisodeDetail, EpisodeWrite, ShowDetail } from "../tv/tvBackend";
import { episodeName } from "../tv/tvFormat";

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-text-muted">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{children}</dd>
    </>
  );
}

/** The video line of an episode: codec, size, HDR and bitrate of its first video stream. */
function videoLine(detail: EpisodeDetail): string {
  const stream = detail.videos.flatMap((video) => video.streams).find((s) => s.kind === "video");
  if (stream === undefined) return "";
  return [
    stream.codec,
    stream.width > 0 && stream.height > 0 ? `${stream.width}×${stream.height}` : "",
    stream.hdr.join(", "),
    stream.bitrate_kbps >= 1000
      ? t("detail.unit.mbps", { value: String(Math.round(stream.bitrate_kbps / 100) / 10) })
      : "",
  ]
    .filter((part) => part !== "")
    .join(" · ");
}

interface EpisodePanelProps {
  standalone?: boolean;
  episodeId: string;
  showId: string;
}

function scrapeMessage(
  title: string,
  write: EpisodeWrite,
  list: (names: string[]) => string,
): string {
  if (write.item_locked) return t("show.episode.locked", { title });
  const labels = (fields: string[]) =>
    list(
      fields.map((field) => {
        const key = `scrape.field.${field}`;
        return hasMessage(key) ? t(key) : field;
      }),
    );
  const parts = [
    t(write.written.length > 0 ? "show.episode.scraped" : "show.episode.unchanged", { title }),
  ];
  if (write.locked_fields.length > 0) {
    parts.push(t("show.episode.lockedFields", { fields: labels(write.locked_fields) }));
  }
  if (write.kept.length > 0) {
    parts.push(t("show.episode.keptFields", { fields: labels(write.kept) }));
  }
  return parts.join(" · ");
}

/** The permanent episode address. The same panel also opens inline under a season row. */
export function EpisodePage() {
  const { showId, episodeId } = useParams({ from: "/tv/$showId/episode/$episodeId" });
  return (
    <article className="max-w-[1100px] px-(--inset) py-5 @max-[640px]/pane:px-4">
      <EpisodePanel showId={showId} episodeId={episodeId} standalone />
    </article>
  );
}

export function EpisodePanel({ episodeId, showId, standalone = false }: EpisodePanelProps) {
  return (
    <EpisodeRead episodeId={episodeId} showId={showId}>
      {(detail) => <EpisodeContent key={episodeId} detail={detail} standalone={standalone} />}
    </EpisodeRead>
  );
}

function EpisodeHeader({ detail }: { detail: EpisodeDetail }) {
  const format = useFormat();
  const showId = detail.show_id;
  const show = useQueryClient().getQueryData<ShowDetail>(["tv-show", showId]);
  const meta = [
    t("show.episode.number", {
      season: String(detail.season).padStart(2, "0"),
      number: String(detail.number).padStart(2, "0"),
    }),
    detail.first_aired === null ? "" : format.date(detail.first_aired, { timeZone: "UTC" }),
    runtimeLabel(detail.runtime_minutes),
  ];
  return (
    <header className="flex flex-col gap-2 border-b border-solid border-line-section pb-4">
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-2 [&>a]:inline-flex [&>a]:min-h-(--h-btn) [&>a]:items-center">
        <Link className="cv-link mr-auto" to="/tv/$showId" params={{ showId }}>
          {detail.show_title}
        </Link>
        {detail.previous && (
          <Link
            className="cv-link"
            to="/tv/$showId/episode/$episodeId"
            params={{ showId, episodeId: detail.previous.id }}
            title={episodeName(detail.previous)}
          >
            {t("show.episode.previous")}
          </Link>
        )}
        {detail.next && (
          <Link
            className="cv-link"
            to="/tv/$showId/episode/$episodeId"
            params={{ showId, episodeId: detail.next.id }}
            title={episodeName(detail.next)}
          >
            {t("show.episode.next")}
          </Link>
        )}
      </nav>
      <h1 className="type-page-title m-0 break-words">{episodeName(detail)}</h1>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <p className="type-small m-0 text-text-muted">{meta.filter(Boolean).join(" · ")}</p>
        <RatingStrip
          ratings={detail.ratings}
          link={{
            kind: "episode",
            ids: idMap(detail.ids),
            title: detail.title,
            year: Number(detail.first_aired?.slice(0, 4) ?? 0),
            show: { ids: idMap(show?.ids ?? []), title: detail.show_title },
            season: detail.season,
            episode: detail.number,
          }}
        />
      </div>
    </header>
  );
}

function EpisodeContent({ detail, standalone }: { detail: EpisodeDetail; standalone: boolean }) {
  const { id: episodeId, show_id: showId } = detail;
  const format = useFormat();
  const queryClient = useQueryClient();
  const streamsId = useId();
  const nfoId = useId();
  const [nfoOpen, setNfoOpen] = useState(false);
  const [streams, setStreams] = useState(false);
  const backend = currentTvBackend();
  const nfo = useQuery({
    queryKey: ["tv-nfo", episodeId],
    queryFn: () => backend.episodeNfo(episodeId),
    staleTime: 0,
  });
  const openFolder = useOpenFolder(episodeName(detail));
  const [scraping, setScraping] = useState(false);

  const rows = mediaRows(detail, format);
  const name = episodeName(detail);
  const audio = rows.audio
    .map((row) => [row.format, row.channels, row.language].filter((p) => p !== "").join(" "))
    .join(" · ");
  const subtitles = [...new Set(rows.subtitles.map((row) => row.language).filter((l) => l !== ""))];
  const file = detail.videos[0];
  const missingFiles = detail.availability === "missing" || detail.availability === "offline";

  const scrape = () => {
    setScraping(true);
    void backend
      .scrapeEpisode(episodeId)
      .then((write) => {
        showToast({ message: scrapeMessage(name, write, format.list) });
        if (write.item_locked) return;
        void queryClient.invalidateQueries();
      })
      .catch((error: unknown) => {
        const noMatch = error instanceof DetailRequestError && error.code === "no_match";
        notify({
          severity: "error",
          title: noMatch
            ? t("show.episode.noMatch", { title: name })
            : t("show.episode.scrapeFailed", { title: name }),
          detail: error instanceof Error ? error.message : String(error),
        });
      })
      .finally(() => setScraping(false));
  };

  const actionSize = standalone ? "md" : "sm";
  const actionLink =
    "cv-link inline-flex min-h-(--h-btn-sm) items-center self-start text-(length:--fs-12)";
  return (
    <div
      data-testid="episode-panel"
      data-show={showId}
      className={standalone ? "pb-4" : "px-4 pb-4"}
    >
      {standalone && <EpisodeHeader detail={detail} />}
      {detail.multi_episode && (
        <p className="type-small mt-3 mb-0 text-warn">{t("show.episode.shared")}</p>
      )}
      {/* Narrow panes: a smaller still and one fact per row; on a phone the still, the facts and
          the buttons stack. */}
      <div className="flex gap-5 pt-4 @max-[640px]/pane:flex-col @max-[640px]/pane:gap-4">
        <div className="relative aspect-video w-[240px] shrink-0 overflow-hidden rounded-(--r-10) bg-surface-raised @max-[860px]/pane:w-[180px] @max-[640px]/pane:w-full">
          {detail.thumb === null ? (
            <PlaceholderStill title={detail.show_title} index={detail.number} />
          ) : (
            <DetailImage image={detail.thumb} size="hero" className="object-cover" />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <p className="m-0 leading-[1.55] break-words whitespace-pre-wrap">
            {detail.plot === "" ? t("show.episode.noPlot") : detail.plot}
          </p>
          <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)_96px_minmax(0,1fr)] gap-x-3 gap-y-[5px] @max-[860px]/pane:grid-cols-[96px_minmax(0,1fr)]">
            <Fact label={t("show.episode.directed")}>{format.list(detail.directors) || "–"}</Fact>
            <Fact label={t("show.episode.written")}>{format.list(detail.writers) || "–"}</Fact>
            {standalone && detail.guests.length > 0 && (
              <Fact label={t("show.episode.guests")}>
                {format.list(detail.guests.map((guest) => guest.name))}
              </Fact>
            )}
            <Fact label={t("movie.tech.video")}>{videoLine(detail) || "–"}</Fact>
            <Fact label={t("movie.tech.audio")}>{audio || "–"}</Fact>
            <Fact label={t("movie.tech.subtitles")}>{format.list(subtitles) || "–"}</Fact>
            <Fact label={t("movie.tech.nfo")}>
              {nfo.isError ? (
                <span role="alert" className="flex flex-wrap items-center gap-2 text-warn">
                  {t("show.episode.nfoFailed", { reason: nfo.error.message })}
                  <Button size="sm" disabled={nfo.isFetching} onClick={() => void nfo.refetch()}>
                    {t("detail.error.retry")}
                  </Button>
                </span>
              ) : nfo.data === undefined ? (
                "…"
              ) : (
                <span
                  className={`inline-flex items-center gap-1.5 ${nfo.data.sync === "in_sync" ? "text-ok" : "text-warn"}`}
                >
                  <Icon icon={nfo.data.sync === "in_sync" ? Check : TriangleAlert} size={14} />
                  {t(
                    nfo.data.sync === "in_sync"
                      ? "show.episode.nfoOk"
                      : nfo.data.sync === "missing"
                        ? "show.episode.nfoMissing"
                        : nfo.data.sync === "external_change"
                          ? "detail.nfo.sync.external_change"
                          : "show.episode.nfoDiffers",
                  )}
                </span>
              )}
            </Fact>
          </dl>
          {file === undefined ? null : (
            <div className="cv-selectable type-code flex text-text-2">
              <PathText path={joinPath(detail.folder, file.name)} />
            </div>
          )}
          <MovieTags tags={detail.tags} />
        </div>
        <div className="flex w-max max-w-full min-w-[132px] shrink-0 flex-col gap-1.5 @max-[640px]/pane:w-full @max-[640px]/pane:flex-row @max-[640px]/pane:flex-wrap @max-[640px]/pane:items-center">
          <Button
            size={actionSize}
            variant={standalone ? "primary" : "default"}
            icon={Play}
            disabledReason={
              missingFiles || file === undefined ? t("show.episode.noFile") : undefined
            }
            onClick={() => void playTitle(episodeId, name)}
          >
            {t("title.action.play")}
          </Button>
          <Button
            size={actionSize}
            icon={FolderOpen}
            disabledReason={detail.folder === "" ? t("title.openFolder.none") : undefined}
            onClick={() => openFolder(detail.folder)}
          >
            {t("title.action.openFolder")}
          </Button>
          <Button size={actionSize} icon={ScanSearch} disabled={scraping} onClick={scrape}>
            {t("show.episode.scrape")}
          </Button>
          {!missingFiles && file !== undefined && <SubtitleLink compact id={episodeId} />}
          {!standalone && (
            <Link
              className={actionLink}
              to="/tv/$showId/episode/$episodeId"
              params={{ showId, episodeId }}
            >
              {t("show.episode.open")}
            </Link>
          )}
          <Link
            className={actionLink}
            to="/tv/$showId/episode/$episodeId/edit"
            params={{ showId, episodeId }}
          >
            {t("title.menu.edit")}
          </Link>
          {standalone && (
            <button
              type="button"
              className={actionLink}
              aria-controls={nfoId}
              aria-expanded={nfoOpen}
              onClick={() => setNfoOpen((open) => !open)}
            >
              {t(nfoOpen ? "movie.nfo.hide" : "movie.nfo.show")}
            </button>
          )}
          <button
            type="button"
            aria-expanded={streams}
            aria-controls={streamsId}
            onClick={() => setStreams((value) => !value)}
            className={actionLink}
          >
            {streams ? t("show.episode.hideStreams") : t("show.episode.allStreams")}
          </button>
        </div>
      </div>
      {standalone && nfoOpen && (
        <NfoPanel
          id={nfoId}
          itemId={episodeId}
          open
          nfo={nfo.data}
          error={nfo.error}
          onHide={() => setNfoOpen(false)}
          onRewrite={() => void runNfoAction("rewrite", selectionScope([episodeId]))}
        />
      )}
      <TechnicalDetails
        id={streamsId}
        embedded
        detail={{ ...detail, title: name, media_source: "", edition: "" }}
        open={streams}
        onHide={() => setStreams(false)}
      />
    </div>
  );
}
