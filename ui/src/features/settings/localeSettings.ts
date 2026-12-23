import { useEffect } from "react";

import { useLocaleStore } from "../../i18n/locale";
import { applyLanguage, useInterfaceLanguage } from "../../i18n/language";
import type { SizeBase } from "../../i18n/locale";
import { readSetting, useSetting, useSettingsStore } from "./settingsStore";

/** Read stored preferences before rendering the first screen, including onboarding. */
export async function prepareLanguage(): Promise<void> {
  await useSettingsStore.getState().load();
  await applyLanguage(readSetting<string>("general.language"));
}

/**
 * Applies the regional format (`general.locale`) and the file size units (`advanced.size-units`)
 * as they change, so every date, number and size in the app follows them at once.
 */
export function useLocaleSettings(): void {
  const language = useSetting<string>("general.language");
  useInterfaceLanguage((state) => state.language);
  useEffect(() => {
    const sync = () => void applyLanguage(language);
    sync();
    if (language !== "system") return;
    window.addEventListener("languagechange", sync);
    return () => window.removeEventListener("languagechange", sync);
  }, [language]);
  const locale = useSetting<string>("general.locale");
  const sizeUnits = useSetting<SizeBase>("advanced.size-units");
  const setPreference = useLocaleStore((state) => state.setPreference);
  const setSizeBase = useLocaleStore((state) => state.setSizeBase);

  useEffect(() => {
    setPreference(locale);
  }, [locale, setPreference]);

  useEffect(() => {
    setSizeBase(sizeUnits);
  }, [sizeUnits, setSizeBase]);
}
