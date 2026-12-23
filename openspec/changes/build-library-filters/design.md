## Context

The shared database filter can represent Boolean logic. The catalogue exposes filter types, display labels and observed values per library.

## Decisions

Send a list of required groups, each containing one or more alternatives. Keep negation on each condition. A draft remains local until Apply. Use the same condition evaluation for counts, selection and listings. Restrict the number of groups and terms to keep generated queries small.

## Risks

A malformed filter could broaden a bulk selection. Reject invalid groups at the command boundary and incomplete fields in the editor. Report unavailable fields instead of silently replacing a saved condition.
