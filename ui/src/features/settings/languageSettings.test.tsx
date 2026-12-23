import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it } from "vitest";

import { t } from "../../i18n/catalog";
import { applyLanguage } from "../../i18n/language";
import { AppearanceSection } from "./AppearanceSection";
import { prepareLanguage, useLocaleSettings } from "./localeSettings";
import { createMemoryBackend, setSettingsBackend } from "./settingsBackend";
import { settleSettingSaves, useSettingsStore } from "./settingsStore";

function Appearance() {
  useLocaleSettings();
  return <AppearanceSection />;
}

afterEach(async () => {
  setSettingsBackend(null);
  await applyLanguage("en");
});

it("uses saved preferences before showing the first screen", async () => {
  const backend = createMemoryBackend({ "general.language": "fr" });
  setSettingsBackend(backend);
  useSettingsStore.setState({ values: {}, status: "idle" });
  await prepareLanguage();
  render(<Appearance />);
  expect(screen.getByRole("combobox", { name: "Langue de l’interface" })).toHaveValue("fr");
  expect(screen.getByRole("combobox", { name: "Format régional" })).toHaveValue("system");
  expect(screen.getByRole("heading", { name: "Apparence" })).toBeVisible();
});

it("keeps UI language, metadata, subtitle naming and regional format independent", async () => {
  const user = userEvent.setup();
  const original = {
    "metadata.language": "it",
    "general.locale": "de-DE",
    "subtitles.language-style": "ISO2",
  };
  const backend = createMemoryBackend(original);
  setSettingsBackend(backend);
  useSettingsStore.setState({ values: original, status: "ready" });
  render(<Appearance />);
  const choice = screen.getByRole("combobox", { name: "Interface language" });
  expect(choice).toHaveValue("en");
  await user.selectOptions(choice, "fr");
  await waitFor(() => expect(document.documentElement.lang).toBe("fr"));
  expect(screen.getByRole("combobox", { name: t("settings.general.locale.title") })).toHaveValue(
    "de-DE",
  );
  await settleSettingSaves();
  expect(backend.stored).toEqual({ ...original, "general.language": "fr" });
  await user.selectOptions(choice, "en");
  await settleSettingSaves();
  expect(backend.stored).toEqual(original);
  expect(document.documentElement.lang).toBe("en");
});

it("restores Azerbaijani on startup and keeps the regional format independent", async () => {
  const original = {
    "general.language": "az",
    "general.locale": "az-AZ",
    "metadata.language": "en",
  };
  const backend = createMemoryBackend(original);
  setSettingsBackend(backend);
  useSettingsStore.setState({ values: {}, status: "idle" });
  await prepareLanguage();
  render(<Appearance />);
  expect(document.documentElement.lang).toBe("az");
  expect(screen.getByRole("combobox", { name: "İnterfeys dili" })).toHaveValue("az");
  expect(screen.getByRole("combobox", { name: t("settings.general.locale.title") })).toHaveValue(
    "az-AZ",
  );
  expect(backend.stored).toEqual(original);
});
