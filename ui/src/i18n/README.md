# Translating CineVault

Choose **Settings › Appearance › Interface language** for English (default), Azerbaijani, French, German, Italian, Brazilian Portuguese, Spanish or Turkish. **Match system**
checks the languages reported by your browser or desktop webview in preference order. A
regional variant like `fr-CA` uses the French translation. If no language matches, CineVault
uses English. **Regional format** controls numbers and dates independently. Changing either
preference preserves metadata and subtitle settings.

## Correct a translation

Find the key in `messages/en/<area>.ts`. Edit its value in the matching UTF-8
`messages/<language>/<area>.json`. Keep the file in English key order for easier review.
Use the same term for an action in the sidebar, its button and any explanation. In French,
use **Analyser**, **Récupérer** and **Renommer** for Scan, Scrape and Rename. Use
**Scannen**, **Abrufen** and **Umbenennen** in German and **Analizar**, **Obtener datos**
and **Renombrar** in Spanish.

- Keep placeholders such as `{name}` intact. Reorder them wherever the sentence requires.
- Use plural branches for counts. In `{count, plural, one {# titre} other {# titres}}` the
  language controls which form appears and the regional format controls how `#` is written.
  Include `other` and preserve exact matches such as `=0`. Add `few` and `many` where needed.
- Keep product names, command examples, file extensions, URLs and setting identifiers intact.
  Separate search keywords with commas. Localize accessibility labels along with visible text.
- When adding an English area, register it in `catalog.ts` and `i18n.test.ts`. Include its
  translation in each supported language and use the same file stem in every language.

## Add a language

1. Create a folder using the primary BCP 47 language code, for example `messages/fr`.
   Copy the small `index.ts` from an existing translation and provide one JSON object per area.
   Each object maps the stable keys to strings.
2. In `language.ts`, add the language's own name to `LANGUAGE_NAMES` and its dynamic import to
   `loaders`. English stays available even when a language chunk fails to load.
3. From `ui/`, run `bun run test --no-fsModuleCache src/i18n src/features/settings/languageSettings.test.tsx`,
   `bun run typecheck` and `bun run build`. The translation tests compare area keys and
   parameters and render counts including zero, one and several plural forms.
4. Run `bun run dev` and check the sidebar, search results, episode editor, confirmation
   dialogs and Settings at desktop and phone widths. Check that long labels wrap or remain
   readable, keyboard controls retain their names and reloading preserves the choice.
   Try a different regional format to verify that numbers and plurals change independently.
