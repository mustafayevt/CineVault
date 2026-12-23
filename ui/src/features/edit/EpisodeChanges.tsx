import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { hasMessage, t } from "../../i18n/catalog";
import { useFormat } from "../../i18n/useFormat";
import { currentEditBackend } from "./editBackend";
import type { EditValue } from "./editBackend";
import { indexFields, isBlank, problemOf, sameValue } from "./editModel";
import { useSession } from "./formContext";

function fieldName(key: string): string {
  if (key === "artwork.thumb") return t("movie.art.thumb");
  const label = `edit.field.${key}`;
  return hasMessage(label) ? t(label) : key;
}

function describe(value: EditValue | undefined): string {
  if (!value || isBlank(value)) return "–";
  switch (value.type) {
    case "text":
    case "date":
    case "number":
      return String(value.value);
    case "list":
      return value.values.join(", ");
    case "ratings":
      return value.ratings
        .map((row) => `${row.source} ${row.value}/${row.max} (${row.votes})`)
        .join(", ");
    case "people":
      return value.people
        .map((person) => [person.name, person.role || person.kind].filter(Boolean).join(" · "))
        .join(", ");
    default:
      return "–";
  }
}

/** Only compare fields the episode form supports. Never offer to clear a missing provider value. */
const comparable = new Set([
  "title",
  "original_title",
  "plot",
  "first_aired",
  "runtime",
  "studios",
  "ratings",
  "cast",
  "crew",
  "artwork.thumb",
]);

function ProviderComparison() {
  const session = useSession();
  const { id } = session.target;
  const format = useFormat();
  const preview = useQuery({
    queryKey: ["episode-preview", id],
    queryFn: () => currentEditBackend().previewEpisode(id),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  if (preview.isError)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 text-warn">
        {t("show.episode.previewError", { reason: preview.error.message })}
        <Button size="sm" onClick={() => void preview.refetch()}>
          {t("detail.error.retry")}
        </Button>
      </div>
    );
  if (!preview.data) return <p role="status">{t("show.episode.previewLoading")}</p>;
  const fields = indexFields(preview.data);
  const unavailable: string[] = [];
  const rows = [...session.base.values()].flatMap(({ key, lock, value }) => {
    if (lock === null || !comparable.has(key)) return [];
    const offered = fields.get(key)?.value;
    if (
      !offered ||
      offered.type !== value.type ||
      isBlank(offered) ||
      (offered.type === "text" && !offered.value.trim()) ||
      (key === "runtime" && offered.type === "number" && !offered.value) ||
      problemOf(key, offered)
    ) {
      unavailable.push(fieldName(key));
      return [];
    }
    const current = session.get(key);
    const match = sameValue(current, offered);
    const allowReset =
      !match || (!session.restoring.has(key) && (session.locked.has(lock) || session.isDirty(key)));
    return [
      <div key={key} className="flex flex-col gap-2 border-t border-solid border-line-row py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{fieldName(key)}</strong>
          {allowReset ? (
            <Button size="sm" onClick={() => session.set(key, offered, "provider")}>
              {t("show.episode.restore", { field: fieldName(key) })}
            </Button>
          ) : (
            <span className="type-small text-text-muted">{t("show.episode.match")}</span>
          )}
        </div>
        {!match && (
          <dl className="m-0 grid grid-cols-1 gap-3 @pane-md:grid-cols-2">
            <div className="min-w-0">
              <dt className="type-small text-text-muted">{t("show.episode.current")}</dt>
              <dd className="m-0 break-words whitespace-pre-wrap">{describe(current)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="type-small text-text-muted">{t("show.episode.provider")}</dt>
              <dd className="m-0 break-words whitespace-pre-wrap">{describe(offered)}</dd>
            </div>
          </dl>
        )}
      </div>,
    ];
  });
  return (
    <div>
      {rows}
      {unavailable.length > 0 && (
        <p className="type-small m-0 text-text-muted">
          {t("show.episode.unavailable", { fields: format.list(unavailable) })}
        </p>
      )}
    </div>
  );
}

export function EpisodeChanges({ shared }: { shared: boolean }) {
  const [compare, setCompare] = useState(false);
  const session = useSession();
  const format = useFormat();
  const locked = [...session.base.values()]
    .filter((field) => field.lock !== null && session.locked.has(field.lock))
    .map((field) => fieldName(field.key));
  const restoring = session.dirtyKeys.filter((key) => session.restoring.has(key));
  return (
    <Card className="mb-4">
      <div className="flex flex-col items-start gap-2">
        {shared && <p className="m-0 text-warn">{t("show.episode.shared")}</p>}
        <p className="m-0 text-text-2">{t("show.episode.protect")}</p>
        {session.itemLocked && <p className="m-0 text-warn">{t("show.episode.lockedItem")}</p>}
        {locked.length > 0 && (
          <p className="type-small m-0 text-text-muted">
            {t("show.episode.protected", { fields: format.list(locked) })}
          </p>
        )}
        {restoring.length > 0 && (
          <p role="status" className="m-0 text-text-2">
            {t("show.episode.restoring", { fields: format.list(restoring.map(fieldName)) })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" aria-expanded={compare} onClick={() => setCompare(!compare)}>
            {t(compare ? "show.episode.hideComparison" : "show.episode.compare")}
          </Button>
          {session.dirtyKeys.map((key) => {
            const original = session.base.get(key);
            return (
              original && (
                <Button size="sm" key={key} onClick={() => session.set(key, original.value)}>
                  {t("show.episode.revert", { field: fieldName(key) })}
                </Button>
              )
            );
          })}
        </div>
      </div>
      {compare && <ProviderComparison />}
    </Card>
  );
}
