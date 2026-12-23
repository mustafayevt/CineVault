import { create } from "zustand";

import type { MessageKey } from "./catalog";

/** Only register complete catalogues. The English fallback ships with the shell. */
export const LANGUAGE_NAMES = {
  en: "English",
  de: "Deutsch",
  es: "Español",
  fr: "Français",
  az: "Azərbaycanca",
  it: "Italiano",
  tr: "Türkçe",
  pt: "Português (Brasil)",
} as const;
export type InterfaceLanguage = keyof typeof LANGUAGE_NAMES;
type Translation = Exclude<InterfaceLanguage, "en">;
type Catalogue = Readonly<Partial<Record<MessageKey, string>>>;

const loaders = {
  de: () => import("./messages/de"),
  es: () => import("./messages/es"),
  fr: () => import("./messages/fr"),
  az: () => import("./messages/az"),
  it: () => import("./messages/it"),
  tr: () => import("./messages/tr"),
  pt: () => import("./messages/pt"),
} satisfies Record<Translation, () => Promise<{ default: Catalogue }>>;

function preferredLanguages(): readonly string[] {
  return typeof navigator === "undefined"
    ? []
    : [...(navigator.languages ?? []), navigator.language];
}

export function resolveLanguage(
  preference: string,
  languages: readonly string[] = preferredLanguages(),
): InterfaceLanguage {
  for (const tag of preference === "system" ? languages : [preference]) {
    try {
      const { language } = new Intl.Locale(tag);
      if (Object.hasOwn(LANGUAGE_NAMES, language)) return language as InterfaceLanguage;
    } catch {
      // Some webviews return malformed or empty tags. Try the next reported language.
    }
  }
  return "en";
}

interface LanguageState {
  language: InterfaceLanguage;
  messages: Catalogue;
  plurals: Intl.PluralRules;
  failed: Translation | null;
}

export const useInterfaceLanguage = create<LanguageState>(() => ({
  language: "en",
  messages: {},
  plurals: new Intl.PluralRules("en"),
  failed: null,
}));

let generation = 0;

/** Resolve the newest choice only. A failed chunk must never prevent startup. */
export async function applyLanguage(
  preference: string,
  load = (language: Translation) => loaders[language](),
) {
  const request = ++generation;
  const desired = resolveLanguage(preference);
  const active = useInterfaceLanguage.getState();
  if (active.language === desired && !active.failed) {
    if (typeof document !== "undefined") document.documentElement.lang = desired;
    return;
  }
  let messages: Catalogue = {};
  let failed: Translation | null = null;
  if (desired !== "en") {
    try {
      messages = (await load(desired)).default;
    } catch {
      failed = desired;
    }
  }
  if (request !== generation) return;
  const language = failed === null ? desired : "en";
  if (typeof document !== "undefined") document.documentElement.lang = language;
  useInterfaceLanguage.setState({
    language,
    messages,
    failed,
    plurals: new Intl.PluralRules(language),
  });
}
