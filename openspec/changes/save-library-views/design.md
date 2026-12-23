## Context

The library has separate grid and table settings for each type. Search text comes from the route. The library store holds filters, columns and sorting.

## Decisions

Capture the query and layout in one device-local record. Reuse normal listing queries so newly matched titles appear automatically. Apply a preset only after navigation succeeds. Restore columns and multiple sort keys together. Keep pins out of the compact icon rail and show them in the navigation drawer.

## Risks

Storage can be unavailable. Show when a change cannot be persisted. Validate old records before use and avoid storing title IDs, paths to videos, or a copy of any library response.
