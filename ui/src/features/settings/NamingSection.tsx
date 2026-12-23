import { Select } from "../../components/Select";
import { useEffect, useRef, useState } from "react";

import { Button } from "../../components/Button";
import { Field } from "../../components/Field";
import { Popover } from "../../components/Popover";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Switch } from "../../components/Switch";
import { t } from "../../i18n/catalog";
import { ArtworkNamesRow } from "./ArtworkNamesRow";
import { FormRow, SettingsSection } from "./FormParts";
import {
  COLON_SETTING_KEY,
  colonStyleOf,
  followColonStyle,
  insertToken,
  tokensOf,
} from "./namingModel";
import type { ColonStyle, NamingField } from "./namingModel";
import { METADATA_ONLY_KEY, useMetadataOnly } from "./metadataOnly";

/** The "Rename after Scrape" switch (spec `renamer`, off by default). */
const RENAME_AFTER_SCRAPE_KEY = "renamer.after-scrape";
import { useNamingTemplates } from "./useNamingTemplates";
import type { NamingTemplates } from "./useNamingTemplates";
import { useSettingsStore } from "./settingsStore";

const EXTENSION = /\.[A-Za-z0-9]{2,4}$/;

/** The live examples under the fields, from the plan for the templates being edited. */
function examplesOf(naming: NamingTemplates, colon: ColonStyle) {
  const preview = naming.preview;
  if (preview === undefined) return { folder: null, file: null, episode: null };
  const movies = preview.examples.filter((example) => example.kind !== "episode");
  const pick = movies.find((example) => example.kind === "colon") ?? movies[0];
  // The backend renders the episode template on a built-in sample show, so there is an example
  // whether or not the library holds a show.
  const episode = preview.examples.find((example) => example.kind === "episode");
  return {
    folder: pick === undefined ? null : followColonStyle(pick.folder, pick.title, colon),
    file:
      pick === undefined
        ? null
        : followColonStyle(pick.file, pick.title, colon) +
          (EXTENSION.test(pick.file) ? "" : ".mkv"),
    episode:
      episode === undefined ? null : episode.file + (EXTENSION.test(episode.file) ? "" : ".mkv"),
  };
}

function Example({ text }: { text: string | null }) {
  return (
    <div className="text-(length:--fs-12) text-text-2">
      {t("settingsPage.naming.example")}{" "}
      {/* The sample line keeps its height while the plan is read, so nothing shifts. */}
      <span className="cv-selectable font-mono text-text">{text ?? " "}</span>
    </div>
  );
}

/**
 * Settings, Naming (spec `renamer` "Naming templates in Settings" and "Colon in titles option"):
 * the Movie folder, Movie file and TV episode templates as mono text fields with a live example
 * under each, the token buttons under each field that insert at its cursor, the Style control that fills all three at once, how a colon
 * in a title is written, and the artwork file names (`ArtworkNamesRow`).
 */
export function NamingSection() {
  const naming = useNamingTemplates();
  const [sizeUnit, setSizeUnit] = useState("GB");
  const [places, setPlaces] = useState("2");
  const colon = colonStyleOf(useSettingsStore((state) => state.values[COLON_SETTING_KEY]));
  const metadataOnly = useMetadataOnly();
  const renameAfterScrape = useSettingsStore(
    (state) => state.values[RENAME_AFTER_SCRAPE_KEY] === true,
  );
  // The preset waiting for the answer to "Replace your custom templates?".
  const [asking, setAsking] = useState<string | null>(null);
  const [styleProblem, setStyleProblem] = useState<string | null>(null);
  const inputs = useRef<Partial<Record<NamingField, HTMLInputElement | null>>>({});
  const caret = useRef<{ field: NamingField; at: number } | null>(null);

  // After an insertion the controlled field is drawn again: put the caret behind the token.
  useEffect(() => {
    const pending = caret.current;
    if (pending === null) return;
    caret.current = null;
    const input = inputs.current[pending.field];
    input?.focus();
    input?.setSelectionRange(pending.at, pending.at);
  });

  const insert = (field: NamingField, label: string) => {
    const input = inputs.current[field];
    const text = naming.valueOf(field);
    const start = input?.selectionStart ?? text.length;
    const end = input?.selectionEnd ?? text.length;
    const formatted =
      label === "FileSize" && (sizeUnit !== "GB" || places !== "2")
        ? `FileSize:${sizeUnit}:${places}`
        : label;
    const next = insertToken(text, start, end, formatted);
    caret.current = { field, at: next.caret };
    naming.change(field, next.text, true);
  };

  const presets = naming.styles.filter((style) => style.builtin);
  const hasCustom = naming.styles.some((style) => !style.builtin);
  const active = naming.activeStyle;
  const customActive = active !== undefined && !active.builtin;
  const customStyle = naming.styles.find((style) => !style.builtin);
  const asked = presets.find((preset) => preset.id === asking);

  const choose = async (id: string, discard?: string) => {
    setAsking(null);
    setStyleProblem(await naming.choose(id, discard));
  };

  const examples = examplesOf(naming, colon);
  const row = (
    field: NamingField,
    label: string,
    hint: string | undefined,
    example: string | null,
    tip?: string,
  ) => (
    <FormRow label={label} labelId={`naming-${field}`} hint={hint} align="start">
      <div className="flex flex-col gap-1.5">
        <Field
          mono
          ref={(node) => {
            inputs.current[field] = node;
          }}
          aria-label={t("settingsPage.naming.template", { name: label })}
          spellCheck={false}
          autoComplete="off"
          disabled={!naming.ready}
          value={naming.valueOf(field)}
          error={naming.problemOf(field) ?? undefined}
          onChange={(event) => {
            naming.change(field, event.target.value);
          }}
        />
        <Example text={example} />
        <div
          role="group"
          aria-label={t("settingsPage.naming.tokens", { name: label })}
          className="flex flex-wrap gap-[5px]"
        >
          {tokensOf(field).map((token) => (
            <button
              key={token.label}
              type="button"
              // Keeps the caret in the field while the button is pressed.
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                insert(field, token.label);
              }}
              className="cv-hoverable rounded-(--r-4) border border-solid border-line-edge bg-transparent px-1.5 py-px font-mono text-(length:--fs-11) text-text-2 hover:bg-surface-raised hover:text-text active:bg-surface-pressed"
            >
              {`{${token.label}}`}
            </button>
          ))}
        </div>
        {tip === undefined ? null : (
          <p className="m-0 text-(length:--fs-12) text-text-muted">{tip}</p>
        )}
      </div>
    </FormRow>
  );

  return (
    <SettingsSection id="naming" title={t("settingsPage.naming.title")}>
      <FormRow
        label={t("settings.renamer.metadata-only.title")}
        hint={t("settings.renamer.metadata-only.description")}
        labelId="naming-metadata-only"
      >
        <Switch
          checked={metadataOnly}
          aria-labelledby="naming-metadata-only"
          onCheckedChange={(on) => {
            useSettingsStore.getState().set(METADATA_ONLY_KEY, on);
          }}
        />
      </FormRow>
      <FormRow
        label={t("settings.renamer.after-scrape.title")}
        hint={
          metadataOnly
            ? t("settings.renamer.after-scrape.offByMetadataOnly")
            : t("settings.renamer.after-scrape.description")
        }
        labelId="naming-after-scrape"
      >
        <Switch
          checked={renameAfterScrape && !metadataOnly}
          disabled={metadataOnly}
          aria-labelledby="naming-after-scrape"
          onCheckedChange={(on) => {
            useSettingsStore.getState().set(RENAME_AFTER_SCRAPE_KEY, on);
          }}
        />
      </FormRow>
      <FormRow
        label={t("settingsPage.naming.style")}
        hint={t("settingsPage.naming.style.hint")}
        labelId="naming-style"
        align="start"
      >
        <div className="flex flex-col gap-1.5">
          <Popover
            open={asked !== undefined}
            onOpenChange={(open) => {
              // Only the answer closes it; the wrapper is no button.
              if (!open) setAsking(null);
            }}
            align="start"
            aria-label={t("settingsPage.naming.replace.title")}
            className="w-[340px] max-w-[calc(100vw-32px)]"
            trigger={
              <div className="inline-flex max-w-full self-start">
                <SegmentedControl<string>
                  className="max-w-full flex-wrap"
                  aria-label={t("settingsPage.naming.style")}
                  value={active === undefined ? "" : active.builtin ? active.id : "custom"}
                  options={[
                    ...presets.map((preset) => ({ value: preset.id, label: preset.name })),
                    ...(hasCustom
                      ? [{ value: "custom", label: t("settingsPage.naming.style.custom") }]
                      : []),
                  ]}
                  onChange={(value) => {
                    if (!naming.ready) return;
                    if (value === "custom") {
                      if (!customActive && customStyle !== undefined) void choose(customStyle.id);
                    } else if (value !== active?.id) {
                      if (customActive) setAsking(value);
                      else void choose(value);
                    }
                  }}
                />
              </div>
            }
          >
            <p className="m-0 text-(length:--fs-13) text-text">
              {t("settingsPage.naming.replace.body", { name: asked?.name ?? "" })}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button
                size="sm"
                onClick={() => {
                  setAsking(null);
                }}
              >
                {t("settingsPage.naming.replace.cancel")}
              </Button>
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  if (asked !== undefined) void choose(asked.id, active?.id);
                }}
              >
                {t("settingsPage.naming.replace.go")}
              </Button>
            </div>
          </Popover>
          {styleProblem === null ? null : (
            <div role="alert" className="text-(length:--fs-12) text-danger">
              {styleProblem}
            </div>
          )}
        </div>
      </FormRow>
      <FormRow label={t("settingsPage.naming.size")} hint={t("settingsPage.naming.sizeHint")}>
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label={t("settingsPage.naming.unit")}
            value={sizeUnit}
            options={[
              ...["GB", "GiB", "MB", "MiB"].map((value) => ({ value, label: value })),
              { value: "auto", label: t("settingsPage.naming.auto") },
            ]}
            onValueChange={setSizeUnit}
          />
          <Select
            aria-label={t("settingsPage.naming.places")}
            value={places}
            options={["0", "1", "2", "3"].map((value) => ({
              value,
              label: t("settingsPage.naming.precision", { count: Number(value) }),
            }))}
            onValueChange={setPlaces}
          />
        </div>
      </FormRow>
      {row(
        "movie_folder",
        t("settingsPage.naming.movieFolder"),
        t("settingsPage.naming.movieFolder.hint"),
        examples.folder,
        // {Title} follows each title's choice of title; {OriginalTitle} never does.
        t("settingsPage.naming.titleTokens", {
          title: "{Title}",
          original: "{OriginalTitle}",
          example: "{OriginalTitle} ({Year}) → La Ciudad Dormida (2019)",
        }),
      )}
      {row(
        "movie_file",
        t("settingsPage.naming.movieFile"),
        t("settingsPage.naming.movieFile.hint"),
        examples.file,
      )}
      {row("episode_file", t("settingsPage.naming.episode"), undefined, examples.episode)}
      <FormRow label={t("settingsPage.naming.colon")}>
        <SegmentedControl<ColonStyle>
          aria-label={t("settingsPage.naming.colon")}
          value={colon}
          options={[
            { value: "remove", label: t("settingsPage.naming.colon.remove") },
            { value: "dash", label: t("settingsPage.naming.colon.dash") },
            { value: "lookalike", label: t("settingsPage.naming.colon.lookalike") },
          ]}
          onChange={(value) => {
            useSettingsStore.getState().set(COLON_SETTING_KEY, value);
          }}
        />
      </FormRow>
      <ArtworkNamesRow />
    </SettingsSection>
  );
}
