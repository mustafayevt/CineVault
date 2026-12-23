import { Check } from "lucide-react";
import { Icon } from "../../components/Icon";
import { useShellStore } from "../../stores/shell";
import { PALETTES, paletteOf } from "./palettes";
import { SegmentedControl } from "../../components/SegmentedControl";
import { Select } from "../../components/Select";
import { t } from "../../i18n/catalog";
import { LANGUAGE_NAMES, applyLanguage, useInterfaceLanguage } from "../../i18n/language";
import { Button } from "../../components/Button";
import { isServer } from "../../lib/transport";
import type { MessageKey } from "../../i18n/catalog";
import { detectPlatform } from "../shell/platform";
import type { Platform } from "../shell/platform";
import { FormRow, SettingsSection } from "./FormParts";
import { useSetting, useSettingsStore } from "./settingsStore";
import { interfaceOptions, localeOptions } from "./schema";
import { ZOOM_STEPS, snapZoom } from "./zoom";

type ThemeChoice = "light" | "dark" | "system";

/** The label of the "follow the system" choice: each desktop names its own. */
function systemThemeLabel(platform: Platform): MessageKey {
  if (platform === "macos") return "settingsPage.appearance.matchMac";
  if (platform === "linux") return "settingsPage.appearance.matchSystem";
  return "settingsPage.appearance.match";
}

/**
 * Settings, Appearance (spec `app-shell` "Themes"): Light, Dark or Match Windows (Match macOS,
 * Match system on Linux). The change applies at once and the sidebar's Theme button shows the same
 * choice. Size is the app zoom (80% to 150%); the zoom keys change the same setting.
 */
export function AppearanceSection() {
  const theme = useSetting<ThemeChoice>("appearance.theme");
  const language = useSetting<string>("general.language");
  const region = useSetting<string>("general.locale");
  const failed = useInterfaceLanguage((state) => state.failed);
  const palette = paletteOf(useSetting<string>("appearance.palette"));
  const mode = useShellStore((state) => state.theme);
  const motion = useSetting<string>("appearance.motion");
  const zoom = snapZoom(useSetting<number>("appearance.zoom"));
  const platform = detectPlatform();
  const mac = platform === "macos";
  const browser = isServer();
  return (
    <SettingsSection id="appearance" title={t("settingsPage.appearance.title")}>
      <FormRow
        label={t("settings.general.language.title")}
        hint={t("settings.general.language.description")}
      >
        <Select
          aria-label={t("settings.general.language.title")}
          value={language}
          options={interfaceOptions()}
          className="w-full max-w-[260px]"
          onValueChange={(value) => useSettingsStore.getState().set("general.language", value)}
        />
        {failed && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 text-warn">
            {t("settings.general.language.failed", { language: LANGUAGE_NAMES[failed] })}
            <Button size="sm" onClick={() => void applyLanguage(language)}>
              {t("detail.error.retry")}
            </Button>
          </div>
        )}
      </FormRow>
      <FormRow
        label={t("settings.general.locale.title")}
        hint={t("settings.general.locale.description")}
      >
        <Select
          aria-label={t("settings.general.locale.title")}
          value={region}
          options={localeOptions()}
          className="w-full max-w-[260px]"
          onValueChange={(value) => useSettingsStore.getState().set("general.locale", value)}
        />
      </FormRow>
      <FormRow label={t("settingsPage.appearance.theme")}>
        <SegmentedControl<ThemeChoice>
          aria-label={t("settingsPage.appearance.theme")}
          value={theme}
          options={[
            { value: "light", label: t("settingsPage.appearance.light") },
            { value: "dark", label: t("settingsPage.appearance.dark") },
            {
              value: "system",
              label: t(systemThemeLabel(platform)),
            },
          ]}
          onChange={(value) => {
            useSettingsStore.getState().set("appearance.theme", value);
          }}
        />
      </FormRow>
      <FormRow
        label={t("settings.appearance.palette.title")}
        hint={t("settings.appearance.palette.description")}
        align="start"
      >
        <div
          role="radiogroup"
          aria-label={t("settings.appearance.palette.title")}
          className="grid grid-cols-2 gap-2 @min-[740px]/pane:grid-cols-3 @min-[960px]/pane:grid-cols-5"
        >
          {PALETTES.map((name) => (
            <label
              aria-label={t(`settings.appearance.palette.option.${name}`)}
              key={name}
              className="relative flex min-w-0 cursor-pointer flex-col"
            >
              <input
                className="peer absolute inset-0 z-10 m-0 size-full cursor-pointer opacity-0"
                type="radio"
                name="appearance.palette"
                value={name}
                checked={palette === name}
                onChange={() => useSettingsStore.getState().set("appearance.palette", name)}
              />
              <span className="flex flex-col overflow-hidden rounded-(--r-6) border border-solid border-line-edge peer-checked:border-gold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring">
                <span
                  data-theme={mode}
                  data-palette={name}
                  aria-hidden="true"
                  className="grid h-16 grid-cols-[28%_1fr] bg-surface-window"
                >
                  <span className="flex flex-col gap-1.5 bg-surface-raised p-2">
                    <span className="h-1 w-2/3 rounded-full bg-gold" />
                    <span className="h-1 rounded-full bg-text-muted opacity-60" />
                    <span className="h-1 w-4/5 rounded-full bg-text-muted opacity-60" />
                  </span>
                  <span className="flex flex-col justify-center gap-2 px-2">
                    <span className="h-1 w-2/3 rounded-full bg-text" />
                    <span className="grid h-7 grid-cols-3 gap-1">
                      <span className="rounded-(--r-4) bg-gold" />
                      <span className="rounded-(--r-4) bg-surface-active" />
                      <span className="rounded-(--r-4) bg-surface-active" />
                    </span>
                  </span>
                </span>
                <span className="flex items-center justify-between gap-1 border-t border-solid border-line-row px-2 py-1.5">
                  {t(`settings.appearance.palette.option.${name}`)}
                  {palette === name ? <Icon icon={Check} size={14} className="text-gold" /> : null}
                </span>
              </span>
            </label>
          ))}
        </div>
      </FormRow>
      <FormRow
        label={t("settings.appearance.motion.title")}
        hint={t("settings.appearance.motion.description")}
      >
        <SegmentedControl
          aria-label={t("settings.appearance.motion.title")}
          value={motion}
          options={[
            { value: "system", label: t("settings.appearance.motion.option.system") },
            { value: "reduced", label: t("settings.appearance.motion.option.reduced") },
          ]}
          onChange={(value) => useSettingsStore.getState().set("appearance.motion", value)}
        />
      </FormRow>
      {browser ? null : (
        <FormRow
          label={t("settingsPage.appearance.size")}
          hint={t(
            mac ? "settingsPage.appearance.size.hintMac" : "settingsPage.appearance.size.hint",
          )}
        >
          <Select
            className="w-[120px]"
            aria-label={t("settingsPage.appearance.size")}
            options={ZOOM_STEPS.map((step) => ({
              value: String(step),
              label: t("settingsPage.appearance.sizeOption", { percent: step }),
            }))}
            value={String(zoom)}
            onValueChange={(value) => {
              useSettingsStore.getState().set("appearance.zoom", Number(value));
            }}
          />
        </FormRow>
      )}
    </SettingsSection>
  );
}
