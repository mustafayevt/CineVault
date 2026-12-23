## Decisions

Keep English embedded for startup and fallback. Load each language with its own dynamic import. Resolve the preferred supported operating system language from the webview's language list. Persist the choice independently of regional number formatting. A newer request supersedes a slower catalogue load.

Read preferences before the first screen, update the document language and refresh the visible settings and shell without reloading the window. Keep input and navigation state intact. Check all translation keys and placeholder names against English in tests.

## Risks

An offline client may lack a language chunk. Fall back to English, report the problem, and keep the stored preference for next startup. Use the grammar rules of the active translation and the number formatting of the chosen region.
