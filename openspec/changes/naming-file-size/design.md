## Context

The existing filesize alias renders decimal GB with two places. The file model already sums stacked videos and excludes covered disc markers.

## Decisions

- Keep the default alias and store customized choices as per-token renderer parameters on the raw movie or episode videoFilesize field. This preserves existing templates, including explicit units, without changing the settings schema.
- Render each size choice in the existing examples. Keep other advanced syntax intact. Use the same precision rules on desktop, server and CLI.
- Automatic units use decimal GB above or at one billion bytes, MB below. Explicit units are stable across size changes.

## Risks

Older binaries cannot interpret new precision arguments. Existing profiles retain their existing meaning until deliberately edited. Preview before applying.
