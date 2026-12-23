## Context

The matcher asks a provider for candidates before scoring them. A comparison alone cannot recover a provider response with zero hits.

## Decisions

- Keep ID lookup, literal search and the leading-year retry first. Stop at the first nonempty response. Only the primary German metadata language enables additional requests.
- Try at most three alternatives. Expand German letters to ASCII when present. For ASCII input, try umlauts and sharp S separately and together. Preserve case and skip ambiguous `ue` after a vowel or q. Literal hits always win because spellings like Masse and Maße can mean different things.
- Use the successful spelling for ranking, including the second pass with runtime evidence. Retain the year and the existing ambiguity and conflict rules. Store the spelling as an optional part of the score explanation for review. Keep original metadata and file names intact.

## Risks

Empty German searches may cost extra provider calls. The cap and early stop limit traffic. A dictionary could distinguish more names, but would add a large maintenance burden.
