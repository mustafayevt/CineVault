import { Archive, FolderOpen, RefreshCw, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { commands } from "../../bindings";
import type { BackupActionDto, BackupSummaryDto, RestoreScopeDto } from "../../bindings";
import { Button } from "../../components/Button";
import { Checkbox } from "../../components/Checkbox";
import { Field } from "../../components/Field";
import { Select } from "../../components/Select";
import { t } from "../../i18n/catalog";
import { isServer } from "../../lib/transport";
import { currentPickerBackend } from "../pickers/pickerBackend";
import { FormRow, ROW_BLOCK, SettingsSection } from "../settings/FormParts";

export function BackupsSection() {
  const [summary, setSummary] = useState<BackupSummaryDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [scope, setScope] = useState<RestoreScopeDto>("library");
  const [confirmed, setConfirmed] = useState(false);
  const [password, setPassword] = useState("");
  const [days, setDays] = useState("");
  const [keep, setKeep] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const report = summary?.report;
  const resetReview = () => {
    setPassword("");
    setConfirmed(false);
    setScope("library");
    setSummary((current) => (current === null ? null : { ...current, report: null }));
  };

  async function run(action: BackupActionDto) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    setError("");
    resetReview();
    try {
      const result = await commands.manageBackups(
        action,
        action.kind === "schedule" && isServer() ? password : null,
      );
      if (result.status === "error") {
        setError(result.error || t("backups.failed"));
        return;
      }
      const data = result.data;
      setSummary(data);
      setName(data.created ?? (data.copies.includes(name) ? name : (data.copies[0] ?? "")));
      setDays(String(data.interval_days));
      setKeep(String(data.keep));
      setFolder(null);
      if (data.created !== null) setMessage(t("backups.created", { name: data.created }));
      if (action.kind === "configure") setMessage(t("backups.saved"));
    } catch {
      setError(t("backups.failed"));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFolder() {
    try {
      const [path] = await currentPickerBackend().pick("folder", { title: t("backups.newFolder") });
      if (path !== undefined) setFolder(path);
    } catch {
      setError(t("backups.failed"));
    }
  }
  const valid = (value: string, max: number) =>
    Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= max;
  return (
    <SettingsSection id="backups" title={t("backups.title")}>
      <FormRow label={t("backups.title")} hint={t("backups.intro")}>
        <div className="flex flex-wrap gap-2">
          <Button
            icon={summary === null ? Archive : RefreshCw}
            disabled={busy}
            onClick={() => void run({ kind: "list" })}
          >
            {summary === null ? t("backups.open") : t("backups.refresh")}
          </Button>
          {summary !== null && summary.pending === null && !summary.unavailable && (
            <Button icon={Archive} disabled={busy} onClick={() => void run({ kind: "create" })}>
              {t("backups.create")}
            </Button>
          )}
        </div>
        <div role="status" className="mt-1 text-text-muted [overflow-wrap:anywhere]">
          {busy ? t("backups.busy") : message}
        </div>
        {summary?.unavailable && (
          <p role="alert" className="mt-2 text-text-2">
            {t("backups.unavailable")}
          </p>
        )}
        {error !== "" && (
          <div role="alert" className="mt-2 [overflow-wrap:anywhere]">
            {error}
          </div>
        )}
      </FormRow>
      {summary !== null &&
        (summary.pending !== null ? (
          <div className={ROW_BLOCK}>
            <div role="status" className="[overflow-wrap:anywhere]">
              {t("backups.pending", { name: summary.pending })}
            </div>
            <Button
              className="self-start"
              disabled={busy}
              onClick={() => void run({ kind: "cancel" })}
            >
              {t("backups.cancel")}
            </Button>
          </div>
        ) : (
          <>
            <FormRow align="start" label={t("backups.select")}>
              {summary.copies.length === 0 ? (
                summary.unavailable ? null : (
                  t("backups.empty")
                )
              ) : (
                <div className="flex min-w-0 flex-col gap-3">
                  <Select
                    aria-label={t("backups.select")}
                    value={name}
                    options={summary.copies.map((copy) => ({ value: copy, label: copy }))}
                    disabled={busy}
                    onValueChange={(value) => {
                      resetReview();
                      setName(value);
                    }}
                  />
                  <Button
                    className="self-start"
                    icon={ShieldCheck}
                    disabled={busy || !name}
                    onClick={() => void run({ kind: "verify", name })}
                  >
                    {t("backups.verify")}
                  </Button>
                  {report != null && (
                    <>
                      <div role="status" className="font-(weight:--fw-700)">
                        {t("backups.verified")}
                      </div>
                      <div>
                        {t("backups.counts", {
                          schema: report.schema,
                          items: report.items,
                          files: report.files,
                        })}
                      </div>
                      <div>
                        {t("backups.changes", {
                          missing: report.missing,
                          changed: report.changed,
                          inaccessible: report.inaccessible,
                        })}
                      </div>
                      {report.examples.length > 0 && (
                        <details>
                          <summary>{t("backups.examples")}</summary>
                          <ul className="[overflow-wrap:anywhere]">
                            {report.examples.map((example, index) => (
                              <li key={index}>{example}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                      <label className="flex flex-col gap-1">
                        {t("backups.scope")}
                        <Select
                          aria-label={t("backups.scope")}
                          value={scope}
                          disabled={busy}
                          options={[
                            { value: "library", label: t("backups.library") },
                            ...(report.settings === null
                              ? []
                              : [
                                  { value: "settings", label: t("backups.settings") },
                                  { value: "profiles", label: t("backups.profiles") },
                                ]),
                          ]}
                          onValueChange={(value) => {
                            setScope(value as RestoreScopeDto);
                            setConfirmed(false);
                            setPassword("");
                          }}
                        />
                      </label>
                      {scope === "library" && report.canceled_jobs > 0 && (
                        <div>{t("backups.jobs", { count: report.canceled_jobs })}</div>
                      )}
                      <div>{t("backups.warning")}</div>
                      <Checkbox checked={confirmed} onCheckedChange={setConfirmed}>
                        {t("backups.confirm")}
                      </Checkbox>
                      {isServer() && (
                        <Field
                          type="password"
                          autoComplete="current-password"
                          label={t("backups.password")}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                        />
                      )}
                      <Button
                        variant="primary"
                        className="self-start"
                        disabled={busy || !confirmed || (isServer() && !password)}
                        onClick={() =>
                          void run({ kind: "schedule", name, digest: report.digest, scope })
                        }
                      >
                        {t("backups.restore")}
                      </Button>
                    </>
                  )}
                </div>
              )}
            </FormRow>
            <FormRow align="start" label={t("backups.schedule")} hint={t("backups.scheduleHint")}>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-3">
                  <Field
                    label={t("backups.interval")}
                    className="min-w-0 flex-1"
                    type="number"
                    min={1}
                    max={30}
                    value={days}
                    disabled={busy}
                    onChange={(e) => setDays(e.target.value)}
                  />
                  <Field
                    label={t("backups.keep")}
                    className="min-w-0 flex-1"
                    type="number"
                    min={1}
                    max={90}
                    value={keep}
                    disabled={busy}
                    onChange={(e) => setKeep(e.target.value)}
                  />
                </div>
                <div className="[overflow-wrap:anywhere]">
                  {t("backups.folder")}
                  <div className="text-text-muted">{summary.directory}</div>
                </div>
                {!isServer() && (
                  <>
                    <div className="flex flex-wrap gap-2">
                      <Button icon={FolderOpen} disabled={busy} onClick={() => void chooseFolder()}>
                        {t("backups.newFolder")}
                      </Button>
                      <Button disabled={busy} onClick={() => setFolder("")}>
                        {t("backups.default")}
                      </Button>
                    </div>
                    {folder !== null && (
                      <div className="[overflow-wrap:anywhere]">
                        {folder || t("backups.default")}
                        <div className="text-text-muted">{t("backups.folderHint")}</div>
                      </div>
                    )}
                  </>
                )}
                <Button
                  className="self-start"
                  disabled={busy || !valid(days, 30) || !valid(keep, 90)}
                  onClick={() =>
                    void run({
                      kind: "configure",
                      interval_days: Number(days),
                      keep: Number(keep),
                      folder,
                    })
                  }
                >
                  {t("backups.save")}
                </Button>
              </div>
            </FormRow>
          </>
        ))}
    </SettingsSection>
  );
}
