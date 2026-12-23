import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Captions, Download, Search } from "lucide-react";
import { useState } from "react";

import { commands } from "../../bindings";
import type { SubtitleResultDto, SubtitleTargetDto } from "../../bindings";
import { Button } from "../../components/Button";
import { Card } from "../../components/Card";
import { Checkbox } from "../../components/Checkbox";
import { Icon } from "../../components/Icon";
import { Select } from "../../components/Select";
import { Tag } from "../../components/Tag";
import { t } from "../../i18n/catalog";
import { isBrowser } from "../../lib/transport";
import { usePickerClose } from "../scrape/usePickerClose";
import { LANGUAGES } from "../settings/schema";
import { useSettingsStore } from "../settings/settingsStore";
import { useEscapeLayer } from "../shell/escStack";
import { AccountForm } from "./SubtitleAccount";
import { releaseOrder } from "./releaseOrder";
import { problem, readResult, useSubtitleAccount } from "./subtitleQueries";

const options = [
  ...LANGUAGES,
  { value: "pt-BR", label: "Português (Brasil)" },
  { value: "ar", label: "العربية" },
  { value: "bg", label: "Български" },
  { value: "cs", label: "Čeština" },
  { value: "da", label: "Dansk" },
  { value: "el", label: "Ελληνικά" },
  { value: "fa", label: "فارسی" },
  { value: "fi", label: "Suomi" },
  { value: "he", label: "עברית" },
  { value: "hi", label: "हिन्दी" },
  { value: "hr", label: "Hrvatski" },
  { value: "hu", label: "Magyar" },
  { value: "id", label: "Bahasa Indonesia" },
  { value: "no", label: "Norsk" },
  { value: "ro", label: "Română" },
  { value: "sk", label: "Slovenčina" },
  { value: "sr", label: "Српски" },
  { value: "th", label: "ไทย" },
  { value: "uk", label: "Українська" },
  { value: "vi", label: "Tiếng Việt" },
];

function flags(track: { forced: boolean; sdh: boolean }) {
  return (
    <>
      {track.forced && <Tag>{t("subtitles.forced")}</Tag>}
      {track.sdh && <Tag>{t("subtitles.sdh")}</Tag>}
    </>
  );
}

export function SubtitleLink({ id, compact = false }: { id: string; compact?: boolean }) {
  if (isBrowser()) return null;
  return (
    <Link
      to="/subtitles/$itemId"
      params={{ itemId: id }}
      className="cv-link inline-flex items-center gap-1.5 self-start"
      aria-label={t("subtitles.title")}
    >
      <Icon icon={Captions} size={16} />
      {t(compact ? "subtitles.short" : "subtitles.title")}
    </Link>
  );
}

function Finder({ id, target }: { id: string; target: SubtitleTargetDto }) {
  const client = useQueryClient();
  const language = useSettingsStore(
    (s) => options.find((o) => o.value === s.values["subtitles.language"])?.value ?? "en",
  );
  const forced = useSettingsStore((s) => s.values["subtitles.forced"] === true);
  const sdh = useSettingsStore((s) => s.values["subtitles.sdh"] === true);
  const filters = [language, forced, sdh].join(":");
  const [results, setResults] = useState<{ filters: string; rows: SubtitleResultDto[] } | null>(
    null,
  );
  const rows = results?.filters === filters ? results.rows : null;
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const busy = pending !== null;
  const covered = target.tracks.some(
    (track) => track.language === language && (!forced || track.forced) && (!sdh || track.sdh),
  );
  const choose = (key: string, value: boolean | string) => {
    setResults(null);
    setSaved(null);
    setError(null);
    useSettingsStore.getState().set("subtitles." + key, value);
  };
  const search = async () => {
    setPending("search");
    setResults(null);
    setError(null);
    setSaved(null);
    try {
      const r = await commands.searchSubtitles(id, language, forced, sdh);
      if (r.status === "ok") setResults({ filters, rows: releaseOrder(target.filename, r.data) });
      else setError(problem(r.error));
    } catch {
      setError(problem(null));
    } finally {
      setPending(null);
    }
  };
  const download = async (token: string) => {
    setPending(token);
    setError(null);
    try {
      const r = await commands.downloadSubtitle(id, token);
      if (r.status === "error") {
        setError(problem(r.error));
        if (r.error === "stale" || r.error === "conflict") setResults(null);
        return;
      }
      setSaved(t(r.data.indexed ? "subtitles.saved" : "subtitles.scan", { name: r.data.name }));
      setResults(null);
      for (const key of ["subtitle-target", "movie-detail", "tv-episode", "tv-show", "library"]) {
        void client.invalidateQueries({ queryKey: [key] });
      }
    } catch {
      setError(problem(null));
    } finally {
      setPending(null);
    }
  };
  return (
    <>
      <Card className="flex flex-col gap-3">
        <div>
          <h2 className="m-0 text-(length:--fs-16) font-(weight:--fw-700) [overflow-wrap:anywhere]">
            {target.title}
            {target.season !== null &&
              target.episode !== null &&
              " · " +
                t("show.episode.number", {
                  season: String(target.season).padStart(2, "0"),
                  number: String(target.episode).padStart(2, "0"),
                })}
          </h2>
          <div className="font-mono text-(length:--fs-12) text-text-muted [overflow-wrap:anywhere]">
            {target.filename}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <strong>{t("subtitles.tracks")}</strong>
          {target.tracks.length === 0 && (
            <span className="text-text-muted">{t("subtitles.none")}</span>
          )}
          {target.tracks.map((track, i) => (
            <span key={i} className="flex flex-wrap items-center gap-1">
              <Tag>
                {options.find((o) => o.value === track.language)?.label ||
                  track.language ||
                  t("detail.spec.unknownLanguage")}{" "}
                · {t(track.external ? "subtitles.external" : "subtitles.embedded")}
              </Tag>
              {flags(track)}
            </span>
          ))}
        </div>
      </Card>
      <Card className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Select
            disabled={busy}
            aria-label={t("subtitles.language")}
            className="max-w-full min-w-[160px]"
            options={options}
            value={language}
            onValueChange={(v) => choose("language", v)}
          />
          <Checkbox disabled={busy} checked={forced} onCheckedChange={(v) => choose("forced", v)}>
            {t("subtitles.forced")}
          </Checkbox>
          <Checkbox disabled={busy} checked={sdh} onCheckedChange={(v) => choose("sdh", v)}>
            {t("subtitles.sdh")}
          </Checkbox>
        </div>
        <div role="status" className={covered ? "text-ok" : "text-text-2"}>
          {t(covered ? "subtitles.present" : "subtitles.missing")}
        </div>
        <div className="text-(length:--fs-12) text-text-muted">{t("subtitles.privacy")}</div>
        <Button
          className="self-start"
          variant="primary"
          disabled={busy}
          icon={Search}
          onClick={() => void search()}
        >
          {t(pending === "search" ? "subtitles.searching" : "subtitles.search")}
        </Button>
      </Card>
      {error && (
        <div role="alert" className="text-warn">
          {error}{" "}
          <Link className="cv-link" to="/settings" search={{ section: "providers" }}>
            {t("settingsPage.providers.title")}
          </Link>
        </div>
      )}
      {saved && (
        <Card role="status" className="text-ok [overflow-wrap:anywhere]">
          {saved}
        </Card>
      )}
      {rows && rows.length === 0 && <p role="status">{t("subtitles.noResults")}</p>}
      {rows && rows.length > 0 && (
        <>
          <div>
            <h2 role="status" className="m-0 text-(length:--fs-16) font-(weight:--fw-700)">
              {t("subtitles.results", { count: rows.length })}
            </h2>
            <p className="m-0 text-text-muted">{t("subtitles.quota")}</p>
          </div>
          {rows.map((row) => (
            <Card
              key={row.token}
              compact
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere] @max-[640px]/pane:basis-full">
                <strong>{row.release || row.title}</strong>
                <div className="flex flex-wrap items-center gap-2 text-text-2">
                  {row.title}
                  {row.matched && <Tag variant="ok">{t("subtitles.matched")}</Tag>}
                  {flags(row)}
                  <span>{t("subtitles.downloads", { count: row.downloads })}</span>
                </div>
                <span className="text-(length:--fs-12) text-text-muted">
                  {t("subtitles.destination", { name: row.name })}
                </span>
              </div>
              {row.exists ? (
                <Tag variant="warn">{t("subtitles.exists")}</Tag>
              ) : (
                <Button
                  icon={Download}
                  aria-label={t("subtitles.downloadFor", { release: row.release || row.title })}
                  disabled={busy}
                  onClick={() => void download(row.token)}
                >
                  {t(pending === row.token ? "subtitles.saving" : "subtitles.download")}
                </Button>
              )}
            </Card>
          ))}
        </>
      )}
    </>
  );
}

function DesktopSubtitles({ id }: { id: string }) {
  const status = useSubtitleAccount();
  const target = useQuery({
    queryKey: ["subtitle-target", id],
    queryFn: () => readResult(commands.subtitleTarget(id)),
    enabled: status.data === true,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (status.isError)
    return (
      <div role="alert">
        {t("subtitles.error.keyring")}{" "}
        <Button onClick={() => void status.refetch()}>{t("detail.error.retry")}</Button>
      </div>
    );
  if (status.data === false)
    return (
      <Card>
        <h2 className="mb-3 mt-0 text-(length:--fs-16)">{t("subtitles.setup")}</h2>
        <AccountForm connected={false} />
      </Card>
    );
  if (target.isError)
    return (
      <p role="alert">
        {target.error.message}{" "}
        <Button onClick={() => void target.refetch()}>{t("detail.error.retry")}</Button>
      </p>
    );
  if (status.isPending || !target.data) return <p role="status">{t("subtitles.loading")}</p>;
  return <Finder key={id} id={id} target={target.data} />;
}

export function SubtitlePage() {
  const { itemId } = useParams({ from: "/subtitles/$itemId" });
  const close = usePickerClose();
  useEscapeLayer("picker", true, close);
  return (
    <section className="flex w-full max-w-[960px] flex-col gap-4 px-(--inset) py-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" icon={ArrowLeft} onClick={close}>
          {t("chrome.back")}
        </Button>
        <h1 className="type-page-title m-0">{t("subtitles.title")}</h1>
      </div>
      {isBrowser() ? <div>{t("subtitles.desktop")}</div> : <DesktopSubtitles id={itemId} />}
    </section>
  );
}
