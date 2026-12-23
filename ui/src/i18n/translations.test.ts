import { afterEach, describe, expect, it } from "vitest";

import { EN_AREAS, allMessages, t } from "./catalog";
import type { MessageKey } from "./catalog";
import { LANGUAGE_NAMES, applyLanguage, useInterfaceLanguage } from "./language";

// Include all namespaces, including features that only appear in the desktop app.
const files = import.meta.glob<Record<string, string>>("./messages/*/*.json", {
  eager: true,
  import: "default",
});
const languages = Object.keys(LANGUAGE_NAMES).filter((language) => language !== "en");

/** Exclude the braces around a single-word plural branch, e.g. one {Director}. */
function parameters(text: string) {
  const source = text.replace(/(?:\b(?:zero|one|two|few|many|other)|=\d+)\s*\{/g, " ");
  return [
    ...new Set(
      Array.from(
        source.matchAll(/\{(\w+)(,\s*plural,|\})/g),
        (m) => m[1] + (m[2] === "}" ? "" : ":plural"),
      ),
    ),
  ].sort();
}

afterEach(async () => {
  await applyLanguage("en");
});

function names(text: string) {
  return parameters(text)
    .map((name) => name.replace(":plural", ""))
    .sort();
}

describe.each(languages)("translation %s", (language) => {
  it("has the English keys and placeholder names in each area", () => {
    const prefix = "./messages/" + language + "/";
    const expected = Object.keys(EN_AREAS).map((area) => prefix + area + ".json");
    expect(
      Object.keys(files)
        .filter((path) => path.startsWith(prefix))
        .sort(),
    ).toEqual(expected.sort());
    for (const [name, area] of Object.entries(EN_AREAS)) {
      const translated = files[prefix + name + ".json"] ?? {};
      expect(Object.keys(translated).sort(), name).toEqual(Object.keys(area).sort());
      for (const [key, english] of Object.entries(area)) {
        const copy = translated[key] ?? "";
        expect(copy.trim(), key).not.toBe("");
        expect(names(copy), key).toEqual(names(english));
        if (english.includes(", plural,")) expect(copy, key).toMatch(/\bother\s*\{/);
        for (const selector of english.match(/=\d+(?=\s*\{)/g) ?? []) {
          expect(copy, key).toContain(selector);
        }
      }
    }
  });
  it("loads every area and renders singular, plural and exact matches", async () => {
    await applyLanguage(language);
    const { messages, failed } = useInterfaceLanguage.getState();
    expect(failed).toBeNull();
    expect(Object.keys(messages).sort()).toEqual(Object.keys(allMessages()).sort());
    for (const [key, template] of Object.entries(messages)) {
      const values = parameters(template);
      for (const count of template.includes(", plural,") ? [0, 1, 2, 5, 21, 101] : [1]) {
        const params = Object.fromEntries(
          values.map((name) => [
            name.replace(":plural", ""),
            name.endsWith(":plural") ? count : "x",
          ]),
        );
        const rendered = t(key as MessageKey, params);
        expect(rendered.trim(), key).not.toBe("");
        expect(rendered, key).not.toMatch(/[{}]/);
      }
    }
  });
});
