import { SlidersHorizontal, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { Field } from "../../components/Field";
import { IconButton } from "../../components/IconButton";
import { Popover } from "../../components/Popover";
import { Select } from "../../components/Select";
import { t } from "../../i18n/catalog";
import {
  choices,
  emptyProfile,
  evaluateProfile,
  limits,
  loadProfiles,
  PROFILE_KEY,
  technical,
  validProfile,
} from "./releaseProfiles";
import type { Criterion, ReleaseProfile } from "./releaseProfiles";
import type { TorrentRelease } from "./torrentBackend";

function label(key: Criterion) {
  switch (key) {
    case "minGB":
      return t("wishlist.edit.minSize") + " (GB)";
    case "maxGB":
      return t("wishlist.edit.maxSize") + " (GB)";
    case "minSeeders":
      return t("wishlist.edit.minSeeders");
    default:
      return t(`torrentsPage.cmp.row.${key}`);
  }
}

export function ProfileFit({
  profile,
  release,
}: {
  profile: ReleaseProfile;
  release: TorrentRelease;
}) {
  const { hits, details } = evaluateProfile(profile, release);
  if (!details.length) return null;
  const description = t("torrents.profile.fit", { hits, total: details.length });
  return (
    <Popover
      aria-label={description}
      trigger={
        <button
          type="button"
          onClick={(event) => event.stopPropagation()}
          aria-label={description}
          title={description}
          className="ml-2 shrink-0 rounded-(--r-4) bg-surface-active px-1.5 text-(length:--fs-12) text-gold tabular-nums hover:underline"
        >
          {hits}/{details.length}
        </button>
      }
    >
      <p className="type-body-strong mb-2">{description}</p>
      <dl className="grid max-w-[78vw] grid-cols-[1fr_auto] gap-x-4 gap-y-1">
        {details.map(({ key, state }) => (
          <div className="contents" key={key}>
            <dt>
              {label(key)} · {profile[key]}
            </dt>
            <dd className="text-text-2">{t(`torrents.profile.${state}`)}</dd>
          </div>
        ))}
      </dl>
    </Popover>
  );
}

interface Props {
  active: ReleaseProfile | null;
  onChange: (next: ReleaseProfile | null) => void;
}
export function ReleaseProfileEditor({ active, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [draft, setDraft] = useState(emptyProfile);
  const [error, setError] = useState("");
  const saved = loadProfiles(raw);
  function pick(next: ReleaseProfile | undefined) {
    setDraft(next ?? emptyProfile());
    setSelected(next?.name ?? "");
    setError("");
  }
  function show(next: boolean) {
    if (next) {
      try {
        const current = localStorage.getItem(PROFILE_KEY);
        setRaw(current);
        pick(loadProfiles(current).find((entry) => entry.name === active?.name));
      } catch {
        setError(t("torrents.profile.storage"));
      }
    }
    setOpen(next);
  }
  function apply(next: ReleaseProfile | null) {
    onChange(next);
    setOpen(false);
  }
  function save(remove: boolean) {
    const next = { ...draft, name: draft.name.trim(), exclude: draft.exclude.trim() };
    const rest = saved.filter((p) => p.name !== selected);
    if (!remove) {
      if (!validProfile(next)) return setError(t("torrents.profile.invalid"));
      if (rest.some((p) => p.name.toLowerCase() === next.name.toLowerCase()))
        return setError(t("torrents.profile.duplicate"));
      rest.push(next);
    }
    try {
      if (localStorage.getItem(PROFILE_KEY) !== raw) return setError(t("torrents.profile.changed"));
      localStorage.setItem(PROFILE_KEY, JSON.stringify(rest));
    } catch {
      return setError(t("torrents.profile.storage"));
    }
    apply(remove ? (active?.name === selected ? null : active) : next);
  }
  const patch = (key: keyof ReleaseProfile, value: string) => {
    setError("");
    setDraft((old) => ({ ...old, [key]: value }));
  };
  const title = t("torrents.profile.title");
  return (
    <Dialog
      open={open}
      onOpenChange={show}
      title={title}
      description={t("torrents.profile.description")}
      trigger={
        <Button
          className="min-h-(--h-search) aria-pressed:bg-gold-tint aria-pressed:text-gold"
          icon={SlidersHorizontal}
          aria-pressed={!!active}
          title={title}
          aria-label={title}
        >
          <span className="inline-block max-w-32 truncate align-middle @max-[640px]/pane:sr-only">
            {active?.name ?? title}
          </span>
        </Button>
      }
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          {selected && (
            <IconButton
              icon={Trash2}
              aria-label={t("wishlist.remove")}
              onClick={() => save(true)}
            />
          )}
          {active && <Button onClick={() => apply(null)}>{t("torrents.profile.off")}</Button>}
          <Button variant="primary" onClick={() => save(false)}>
            {t("torrents.profile.use")}
          </Button>
        </div>
      }
    >
      <div className="flex max-h-[52vh] flex-col gap-3 overflow-y-auto px-1 py-1">
        <Select
          aria-label={t("torrents.profile.saved")}
          value={selected}
          className="w-full min-w-0! shrink-0"
          options={[
            { value: "", label: t("torrents.profile.new") },
            ...saved.map(({ name }) => ({ value: name, label: name })),
          ]}
          onValueChange={(value) => pick(saved.find((p) => p.name === value))}
        />
        <Field
          label={t("torrents.profile.name")}
          value={draft.name}
          maxLength={48}
          onChange={(e) => patch("name", e.target.value)}
        />
        <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
          {technical.map((key) => (
            <div key={key} className="flex min-w-0 flex-col gap-1">
              <span className="type-body-strong text-text-2">{label(key)}</span>
              <Select
                aria-label={label(key)}
                value={draft[key]}
                className="w-full min-w-0!"
                options={[
                  { value: "", label: t("wishlist.edit.any") },
                  ...choices[key].map((value) => ({ value, label: value })),
                ]}
                onValueChange={(value) => patch(key, value)}
              />
            </div>
          ))}
          {limits.map((key) => (
            <Field
              key={key}
              label={label(key)}
              inputMode={key === "minSeeders" ? "numeric" : "decimal"}
              placeholder={t("wishlist.edit.noLimit")}
              maxLength={12}
              value={draft[key]}
              onChange={(e) => patch(key, e.target.value.replace(",", "."))}
            />
          ))}
        </div>
        <Field
          label={t("torrents.profile.groups")}
          placeholder={t("torrents.profile.groupsHint")}
          value={draft.exclude}
          maxLength={256}
          onChange={(e) => patch("exclude", e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="text-warn">
          {error}
        </p>
      )}
    </Dialog>
  );
}
