import { afterEach, describe, expect, it, vi } from "vitest";

import { t } from "./catalog";
import { applyLanguage, resolveLanguage, useInterfaceLanguage } from "./language";
import { useLocaleStore } from "./locale";

afterEach(async () => {
  await applyLanguage("en");
  useLocaleStore.setState({ preference: "system" });
});

describe("interface language", () => {
  it("uses the first supported system preference and matches regional variants", () => {
    expect(resolveLanguage("system", ["bad_tag", "zz", "fr-CA", "en-US"])).toBe("fr");
    expect(resolveLanguage("system", ["en-GB", "fr-FR"])).toBe("en");
    expect(resolveLanguage("system", ["es-MX", "en"])).toBe("es");
    expect(resolveLanguage("system", ["de-AT", "fr"])).toBe("de");
    expect(resolveLanguage("system", ["az-Latn-AZ", "en"])).toBe("az");
    expect(resolveLanguage("az-AZ")).toBe("az");
    expect(resolveLanguage("tr-TR")).toBe("tr");
    expect(resolveLanguage("it-IT")).toBe("it");
    expect(resolveLanguage("pt-BR")).toBe("pt");
    expect(resolveLanguage("system", [])).toBe("en");
    expect(resolveLanguage("en", ["fr"])).toBe("en");
    expect(resolveLanguage("fr", ["en"])).toBe("fr");
    expect(resolveLanguage("unavailable", ["fr"])).toBe("en");
  });
  it.each([
    ["az", "Kitabxana", "1 bölüm", "2 bölüm"],
    ["it", "Libreria", "1 episodio", "2 episodi"],
    ["pt", "Biblioteca", "1 episódio", "2 episódios"],
    ["tr", "Kütüphane", "1 bölüm", "2 bölüm"],
    ["de", "Bibliothek", "1 Folge", "2 Folgen"],
    ["es", "Biblioteca", "1 episodio", "2 episodios"],
  ])("switches to %s and pluralizes episode counts", async (language, library, one, two) => {
    await applyLanguage(language);
    expect(document.documentElement.lang).toBe(language);
    expect(t("shell.page.library")).toBe(library);
    expect(t("tv.meta.episodes", { count: 1 })).toBe(one);
    expect(t("tv.meta.episodes", { count: 2 })).toBe(two);
  });
  it("uses French grammar and the preferred region for numbers", async () => {
    useLocaleStore.setState({ preference: "de-DE" });
    await applyLanguage("fr");
    expect(document.documentElement.lang).toBe("fr");
    expect(t("shell.page.library")).toBe("Médiathèque");
    expect(t("tv.meta.episodes", { count: 0 })).toBe("0 épisode");
    expect(t("tv.meta.episodes", { count: 1234 })).toBe("1.234 épisodes");
    await applyLanguage("en");
    expect(t("tv.meta.episodes", { count: 0 })).toBe("0 episodes");
    expect(document.documentElement.lang).toBe("en");
  });
  it("never lets a slow catalogue override a later choice", async () => {
    const first = applyLanguage("fr");
    await applyLanguage("en");
    await first;
    expect(t("shell.page.library")).toBe("Library");
    expect(document.documentElement.lang).toBe("en");
  });
  it("keeps English and indicates a failed catalogue download", async () => {
    const load = vi.fn().mockRejectedValue(new Error("Offline"));
    await applyLanguage("fr", load);
    expect(t("shell.page.library")).toBe("Library");
    expect(useInterfaceLanguage.getState().failed).toBe("fr");
    await applyLanguage("en", load);
    expect(load).toHaveBeenCalledTimes(1);
    expect(useInterfaceLanguage.getState().failed).toBeNull();
  });
});
