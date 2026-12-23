import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { commands } from "../../bindings";
import type { SubtitleAccountDto } from "../../bindings";
import { Button } from "../../components/Button";
import { Field } from "../../components/Field";
import { t } from "../../i18n/catalog";
import { isBrowser } from "../../lib/transport";
import { FormRow } from "../settings/FormParts";

import { accountKey, problem, useSubtitleAccount } from "./subtitleQueries";

export function AccountForm({ connected }: { connected: boolean }) {
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (account: SubtitleAccountDto | null) => {
    setBusy(true);
    setError(null);
    try {
      const reply = await commands.configureSubtitles(account);
      if (reply.status === "error") setError(problem(reply.error));
      else client.setQueryData(accountKey, account !== null);
    } catch {
      setError(problem(null));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {connected ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ok" role="status">
            {t("subtitles.ready")}
          </span>
          <Button
            size="sm"
            disabled={busy}
            title={t("subtitles.disconnectHint")}
            onClick={() => void save(null)}
          >
            {t("subtitles.disconnect")}
          </Button>
        </div>
      ) : (
        <form
          className="flex max-w-[480px] flex-col gap-3"
          autoComplete="off"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void save({
              key: String(data.get("key") ?? "").trim(),
              username: String(data.get("username") ?? "").trim(),
              password: String(data.get("password") ?? ""),
            });
          }}
        >
          <div className="text-text-muted">
            {t("subtitles.setupHint")}{" "}
            <a
              className="cv-link"
              href="https://www.opensubtitles.com/consumers"
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("subtitles.api")}
            </a>
          </div>
          <Field
            label={t("subtitles.key")}
            name="key"
            type="password"
            autoComplete="off"
            maxLength={320}
            required
            disabled={busy}
          />
          <div className="grid min-w-0 grid-cols-2 gap-2 @max-[640px]/pane:grid-cols-1">
            <Field
              label={t("subtitles.user")}
              name="username"
              autoComplete="off"
              maxLength={320}
              required
              disabled={busy}
            />
            <Field
              label={t("subtitles.password")}
              name="password"
              type="password"
              autoComplete="off"
              maxLength={320}
              required
              disabled={busy}
            />
          </div>
          <Button type="submit" className="self-start" disabled={busy}>
            {t(busy ? "subtitles.verifying" : "subtitles.connect")}
          </Button>
        </form>
      )}
      {error && (
        <div role="alert" className="text-warn">
          {error}
        </div>
      )}
    </div>
  );
}

function ProviderRow() {
  const status = useSubtitleAccount();
  return (
    <FormRow label={t("subtitles.short")} align="start">
      {status.isError ? (
        <div role="alert">
          {t("subtitles.error.keyring")}{" "}
          <button type="button" className="cv-link" onClick={() => void status.refetch()}>
            {t("detail.error.retry")}
          </button>
        </div>
      ) : status.data === true ? (
        <AccountForm connected />
      ) : (
        <details>
          <summary className="cv-link mb-2 cursor-pointer">{t("subtitles.setup")}</summary>
          {status.isSuccess && <AccountForm connected={false} />}
        </details>
      )}
    </FormRow>
  );
}

export function SubtitleProvider() {
  return isBrowser() ? null : <ProviderRow />;
}
