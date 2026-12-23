import { Link } from "@tanstack/react-router";
import { Bookmark, Pin, PinOff, RotateCw, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field } from "../../components/Field";
import { Icon } from "../../components/Icon";
import { IconButton } from "../../components/IconButton";
import { t } from "../../i18n/catalog";
import type { TitleType } from "./libraryStore";
import { captureView, persistView, useSavedViews, viewSearch } from "./savedViews";
import type { SaveIssue, SavedView } from "./savedViews";

export function PinnedViews() {
  const pins = useSavedViews().filter((view) => view.pinned);
  if (!pins.length) return null;
  return (
    <div
      role="group"
      aria-label={t("library.views.title")}
      className="mt-0.5 flex flex-col gap-0.5"
    >
      {pins.map((view) => (
        <Link
          key={view.id}
          to="/library"
          search={viewSearch(view)}
          className="cv-hoverable flex min-h-[max(39px,var(--h-nav))] items-center gap-3 rounded-(--r-10) px-3 text-(length:--fs-14) font-(weight:--fw-500) text-text-2 no-underline hover:bg-surface-floating-hover hover:text-text active:bg-surface-pressed"
          title={
            t(view.type === "movies" ? "library.type.movies" : "library.type.tv") +
            " · " +
            view.name
          }
        >
          <Icon icon={Bookmark} size={18} className="shrink-0" />
          <span className="truncate">{view.name}</span>
        </Link>
      ))}
    </div>
  );
}

export function SavedViews({ type, text }: { type: TitleType; text: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<SaveIssue | null>(null);
  const [confirm, setConfirm] = useState<{ view: SavedView; remove: boolean } | null>(null);
  const views = useSavedViews();

  function changeOpen(value: boolean) {
    setName("");
    setConfirm(null);
    setError(null);
    setOpen(value);
  }
  return (
    <Dialog
      title={t("library.views.title")}
      description={t("library.views.description")}
      open={open}
      onOpenChange={changeOpen}
      trigger={<IconButton icon={Bookmark} aria-label={t("library.views.title")} />}
    >
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!name.trim()) return;
          const problem = persistView(captureView(name, type, text));
          setError(problem);
          if (!problem) setName("");
        }}
      >
        <Field
          className="min-w-0 grow"
          label={t("library.views.name")}
          value={name}
          maxLength={64}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="primary" disabled={!name.trim()}>
          {t("library.views.save")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-danger">
          {t(`library.views.${error}`)}
        </p>
      )}
      {views.length > 0 && (
        <ul className="m-0 mt-4 max-h-[45vh] list-none overflow-y-auto p-0">
          {views.map((view) => (
            <li key={view.id} className="border-t border-solid border-line-section py-1.5">
              <div className="flex items-center gap-1">
                <Link
                  to="/library"
                  search={viewSearch(view)}
                  onClick={() => changeOpen(false)}
                  className="min-w-0 grow rounded-(--r-4) p-1 text-text no-underline hover:bg-surface-floating-hover"
                >
                  <div className="truncate font-(weight:--fw-600)">{view.name}</div>
                  <div className="truncate text-(length:--fs-12) text-text-2">
                    {t(view.type === "movies" ? "library.type.movies" : "library.type.tv")} ·{" "}
                    {t(view.layout.view === "grid" ? "library.view.grid" : "library.view.table")}
                    {view.text && ` · ${view.text}`}
                  </div>
                </Link>
                {view.type === type && (
                  <IconButton
                    icon={RotateCw}
                    aria-label={t("library.views.update", { name: view.name })}
                    onClick={() => setConfirm({ view, remove: false })}
                  />
                )}
                <IconButton
                  icon={view.pinned ? PinOff : Pin}
                  aria-label={t(view.pinned ? "library.views.unpin" : "library.views.pin", {
                    name: view.name,
                  })}
                  onClick={() => setError(persistView({ ...view, pinned: !view.pinned }, view))}
                />
                <IconButton
                  icon={Trash2}
                  aria-label={t("library.views.delete", { name: view.name })}
                  onClick={() => setConfirm({ view, remove: true })}
                />
              </div>
              {confirm?.view.id === view.id && (
                <div className="flex flex-wrap items-center justify-end gap-2 p-1">
                  <span className="grow">
                    {t(
                      confirm.remove
                        ? "library.views.confirmDelete"
                        : "library.views.confirmUpdate",
                    )}
                  </span>
                  <Button size="sm" onClick={() => setConfirm(null)}>
                    {t("library.views.cancel")}
                  </Button>
                  <Button
                    size="sm"
                    variant={confirm.remove ? "danger" : "primary"}
                    onClick={() => {
                      const old = confirm.view;
                      setError(
                        persistView(
                          confirm.remove ? old : captureView(old.name, type, text, old),
                          old,
                          confirm.remove,
                        ),
                      );
                      setConfirm(null);
                    }}
                  >
                    {t(confirm.remove ? "library.views.remove" : "library.views.replace")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
