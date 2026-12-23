import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Field } from "../../components/Field";
import { t } from "../../i18n/catalog";
import { showToast } from "../toasts/toastStore";
import { currentTvBackend } from "../tv/tvBackend";
import type { ShowDetail, TvEpisodeRow } from "../tv/tvBackend";
import { seasonTitle } from "../tv/tvFormat";
import { EditFootBar } from "./EditFootBar";
import { currentEditBackend } from "./editBackend";
import type { EpisodeEdit } from "./editBackend";
import { problemOf, value } from "./editModel";
import { episodeChanged, episodeEdit, undoEpisodeEdit } from "./episodeEdit";
import { ITEM_QUERIES, reportNfoProblem } from "./useItemEdit";
import { useLeaveGuard } from "./useLeaveGuard";

type Correction = Partial<Pick<TvEpisodeRow, "title" | "plot">>;

/** Season rows contain the full plot. Keep duplicate numbers separate by item ID. */
function SeasonEditor({ show, season }: { show: ShowDetail; season: number }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const backend = currentEditBackend();
  const [draft, setDraft] = useState<Record<string, Correction>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const rows = show.episodes
    .filter((row) => row.season === season)
    .sort((a, b) => a.number - b.number);
  const label = show.title + " · " + seasonTitle(season);
  const edits: EpisodeEdit[] = [];
  const dirtyKeys: string[] = [];
  const errors: Record<string, string> = {};
  for (const row of rows) {
    const changes = (["title", "plot"] as const).flatMap((key) => {
      const next = draft[row.id]?.[key];
      if (next === undefined || next === row[key]) return [];
      dirtyKeys.push(row.id + "." + key);
      const text = value.text(next);
      const problem = problemOf(key, text);
      if (problem) errors[row.id] = problem;
      return [{ key, value: text, lock: key }];
    });
    if (changes.length) edits.push(episodeEdit(row.id, changes));
  }
  const guard = useLeaveGuard(edits.length > 0);
  const update = (id: string, change: Correction) => {
    setDraft((previous) => ({ ...previous, [id]: { ...previous[id], ...change } }));
    setFailure(null);
  };
  const discard = () => {
    setDraft({});
    setFailure(null);
  };
  const refresh = () =>
    queryClient.invalidateQueries({
      predicate: (q) =>
        ITEM_QUERIES.has(q.queryKey[0]) ||
        (q.queryKey[0] === "item-edit" && q.queryKey[1] === "episode"),
    });
  const save = async () => {
    if (saving || !edits.length || Object.keys(errors).length) return false;
    setSaving(true);
    try {
      const reports = await backend.saveEpisodes(edits);
      const undo = reports.flatMap((report, i) => {
        reportNfoProblem(report.saved, label);
        const edit = edits[i];
        return edit && episodeChanged(report) ? [undoEpisodeEdit(edit.id, report)] : [];
      });
      discard();
      await refresh();
      if (undo.length)
        showToast({
          message: t("show.season.saved", { count: undo.length }),
          undo: async () => {
            const restored = await backend.saveEpisodes(undo);
            for (const report of restored) reportNfoProblem(report.saved, label);
            await refresh();
          },
        });
      return true;
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      setSaving(false);
    }
  };
  useEffect(() => {
    if (saved && edits.length === 0)
      void navigate({ to: "/tv/$showId", params: { showId: show.id } });
  }, [saved, edits.length, navigate, show.id]);
  return (
    <section className="flex min-h-full flex-col">
      <div className="flex max-w-[900px] flex-1 flex-col gap-4 px-(--inset) pt-4 pb-6">
        <Link to="/tv/$showId" params={{ showId: show.id }} className="cv-link self-start">
          {show.title}
        </Link>
        <h1 className="type-page-title m-0">
          {t("show.season.editTitle", { season: seasonTitle(season) })}
        </h1>
        <p className="m-0 text-text-muted">
          {t(rows.length ? "show.season.editHint" : "show.season.noOwned")}
        </p>
        <fieldset
          disabled={saving}
          aria-busy={saving}
          className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
        >
          {rows.map((row) => {
            const number = t("show.episode.number", {
              season: String(season).padStart(2, "0"),
              number: String(row.number).padStart(2, "0"),
            });
            return (
              <Card key={row.id} aria-label={number} className="flex flex-col gap-3">
                <div className="flex items-center gap-3">
                  <strong>{number}</strong>
                  <span
                    className="type-small min-w-0 flex-1 truncate text-text-muted"
                    title={row.file_name}
                  >
                    {row.file_name}
                  </span>
                  {edits.some((edit) => edit.id === row.id) && (
                    <Button
                      size="sm"
                      onClick={() => setDraft((current) => ({ ...current, [row.id]: {} }))}
                    >
                      {t("show.season.revert", { number })}
                    </Button>
                  )}
                </div>
                {row.multi_episode && (
                  <p className="type-small m-0 text-warn">{t("show.episode.shared")}</p>
                )}
                <Field
                  label={t("edit.field.title")}
                  value={draft[row.id]?.title ?? row.title}
                  error={errors[row.id]}
                  onChange={(event) => update(row.id, { title: event.target.value })}
                />
                <label className="flex flex-col gap-1">
                  <span className="type-body-strong text-text-2">{t("edit.field.plot")}</span>
                  <textarea
                    rows={3}
                    className="type-reading min-h-16 resize-y rounded-(--r-6) border border-solid border-line-edge bg-surface-card px-2.5 py-1.5 text-text"
                    value={draft[row.id]?.plot ?? row.plot}
                    onChange={(event) => update(row.id, { plot: event.target.value })}
                  />
                </label>
              </Card>
            );
          })}
        </fieldset>
      </div>
      <div className="sticky bottom-0">
        {failure && (
          <p role="alert" className="m-0 bg-surface-card px-(--inset) py-2 text-danger">
            {t("edit.save.failed", { title: label })} · {failure}
          </p>
        )}
        <EditFootBar
          session={{ dirtyKeys, guard, saving, errors, save, discard, start: () => {} }}
          onSave={() => void save().then(setSaved)}
        />
      </div>
    </section>
  );
}

export function SeasonEditPage() {
  const { showId, seasonNumber } = useParams({ from: "/tv/$showId/season/$seasonNumber/edit" });
  const query = useQuery({
    queryKey: ["tv-show", showId],
    queryFn: () => currentTvBackend().show(showId),
    refetchOnWindowFocus: false,
  });
  if (!query.data) {
    if (query.isError)
      return (
        <div role="alert" className="flex items-center gap-3 p-4">
          {query.error.message}
          <Button onClick={() => void query.refetch()}>{t("detail.error.retry")}</Button>
        </div>
      );
    return <p role="status">{t("tv.loading")}</p>;
  }
  if (query.data.id !== showId || !/^\d+$/.test(seasonNumber))
    return <p role="alert">{t("tv.notFound.body")}</p>;
  return (
    <SeasonEditor
      key={showId + ":" + seasonNumber}
      show={query.data}
      season={Number(seasonNumber)}
    />
  );
}
