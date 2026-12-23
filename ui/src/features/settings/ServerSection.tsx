import { useCallback, useEffect, useState } from "react";

import { Button } from "../../components/Button";
import { Switch } from "../../components/Switch";
import { t } from "../../i18n/catalog";
import { FormRow, SettingsSection } from "./FormParts";
import { useSetting, useSettingsStore } from "./settingsStore";

interface ServerInfo {
  version: string;
  bind: string;
  port: number;
  sessions: number;
  keys: string;
  /** `server` for `cinevault-server`, `desktop` for the desktop app's Browser access. */
  host?: string;
  computer?: string | null;
}

function csrf(): string {
  const value = (window as unknown as Record<string, unknown>).__CINEVAULT_CSRF__;
  return typeof value === "string" ? value : "";
}

async function readInfo(): Promise<ServerInfo> {
  const response = await fetch("/api/server/info", { credentials: "same-origin" });
  if (!response.ok) throw new Error(t("settingsPage.server.error"));
  return (await response.json()) as ServerInfo;
}

/**
 * The Server settings, shown only when the interface is served by the browser server. The address
 * is read-only (it comes from the environment), the password is changed inline, and signing out
 * every session keeps this one.
 */
export function ServerSection() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const permanentDelete = useSetting<boolean>("server.permanent-delete");

  const reload = useCallback(async () => {
    try {
      setInfo(await readInfo());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

  useEffect(() => {
    let active = true;
    readInfo()
      .then((value) => {
        if (active) setInfo(value);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  const change = async () => {
    setMessage(null);
    setError(null);
    const response = await fetch("/api/server/password", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json", "x-cinevault-csrf": csrf() },
      body: JSON.stringify({ current, password, confirm }),
    });
    const body = (await response.json()) as { message?: string };
    if (!response.ok) {
      setError(body.message ?? t("settingsPage.server.error"));
      return;
    }
    setChanging(false);
    setCurrent("");
    setPassword("");
    setConfirm("");
    setMessage(t("settingsPage.server.password.changed"));
    void reload();
  };

  const signOutAll = async () => {
    await fetch("/api/server/sign-out-all", {
      method: "POST",
      credentials: "same-origin",
      headers: { "x-cinevault-csrf": csrf() },
    });
    setMessage(t("settingsPage.server.sessions.signedOut"));
    void reload();
  };

  return (
    <SettingsSection id="server" title={t("settingsPage.server.title")}>
      <FormRow
        label={t("settingsPage.server.address")}
        hint={
          info?.host === "desktop"
            ? t("settingsPage.server.address.desktop", { computer: info.computer ?? "" })
            : t("settingsPage.server.address.hint")
        }
      >
        <code className="text-(length:--fs-13)">
          {info === null ? "…" : `http://${info.bind}:${info.port}`}
        </code>
      </FormRow>
      <FormRow label={t("settingsPage.server.version")}>
        <span className="text-(length:--fs-13)">{info?.version ?? "…"}</span>
      </FormRow>
      <FormRow label={t("settingsPage.server.sessions")}>
        <span className="text-(length:--fs-13)">{info?.sessions ?? "…"}</span>
      </FormRow>
      <FormRow
        label={t("settingsPage.server.keys")}
        hint={
          info?.keys === "locked"
            ? t("settingsPage.server.keys.locked.hint")
            : t("settingsPage.server.keys.hint")
        }
      >
        <span className="text-(length:--fs-13)">
          {info === null
            ? "…"
            : info.keys === "locked"
              ? t("settingsPage.server.keys.locked")
              : info.keys === "configured"
                ? t("settingsPage.server.keys.configured")
                : t("settingsPage.server.keys.unknown")}
        </span>
      </FormRow>
      <FormRow label={t("settingsPage.server.password")} align="start">
        {!changing ? (
          <Button onClick={() => setChanging(true)}>
            {t("settingsPage.server.password.change")}
          </Button>
        ) : (
          <div className="flex max-w-[360px] flex-col gap-2">
            <label className="flex flex-col gap-1 text-(length:--fs-12) text-text-2">
              {t("settingsPage.server.password.current")}
              <input
                type="password"
                autoComplete="current-password"
                placeholder={t("settingsPage.server.password.current")}
                value={current}
                onChange={(event) => setCurrent(event.target.value)}
                className="w-full rounded-(--r-8) border border-solid border-line-section bg-surface-well px-2.5 py-1.5 text-(length:--fs-13)"
              />
            </label>
            <label className="flex flex-col gap-1 text-(length:--fs-12) text-text-2">
              {t("settingsPage.server.password.new")}
              <input
                type="password"
                autoComplete="new-password"
                placeholder={t("settingsPage.server.password.new")}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-(--r-8) border border-solid border-line-section bg-surface-well px-2.5 py-1.5 text-(length:--fs-13)"
              />
            </label>
            <label className="flex flex-col gap-1 text-(length:--fs-12) text-text-2">
              {t("settingsPage.server.password.confirm")}
              <input
                type="password"
                autoComplete="new-password"
                placeholder={t("settingsPage.server.password.confirm")}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                className="w-full rounded-(--r-8) border border-solid border-line-section bg-surface-well px-2.5 py-1.5 text-(length:--fs-13)"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void change()}>
                {t("settingsPage.server.password.change")}
              </Button>
              <Button onClick={() => setChanging(false)}>
                {t("settingsPage.browserAccess.cancel")}
              </Button>
            </div>
          </div>
        )}
      </FormRow>
      <FormRow
        label={t("settings.server.permanent-delete.title")}
        hint={t("settings.server.permanent-delete.description")}
      >
        <Switch
          checked={permanentDelete}
          aria-label={t("settings.server.permanent-delete.title")}
          onCheckedChange={(on) => {
            useSettingsStore.getState().set("server.permanent-delete", on);
          }}
        />
      </FormRow>
      <FormRow
        label={t("settingsPage.server.sessions")}
        hint={t("settingsPage.server.sessions.hint")}
      >
        <Button onClick={() => void signOutAll()}>
          {t("settingsPage.server.sessions.signOutAll")}
        </Button>
      </FormRow>
      {error !== null ? (
        <p role="alert" className="px-4 py-2 text-(length:--fs-12) text-danger">
          {error}
        </p>
      ) : null}
      {message !== null ? (
        <p role="status" className="px-4 py-2 text-(length:--fs-12) text-text-muted">
          {message}
        </p>
      ) : null}
    </SettingsSection>
  );
}
