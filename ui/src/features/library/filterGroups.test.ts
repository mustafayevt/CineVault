import { expect, it } from "vitest";
import { createSyntheticBackend, syntheticRow } from "./syntheticLibrary";
import { ready, ruleFor, validGroups } from "./filterGroups";

it("filters before limiting, with OR inside groups and AND between them", async () => {
  const backend = createSyntheticBackend(300);
  const rows = Array.from({ length: 300 }, (_, index) => syntheticRow(index));
  const groups = [
    [1990, 2005].map((number) => ({ ...ruleFor("year"), number })),
    [{ ...ruleFor("path"), negated: true, values: ["midnight"] }],
  ];
  const result = await backend.rows(
    { kind: "movies", sort: [], filters: [], search: "", groups },
    0,
    1,
  );
  const wanted = rows.filter(
    (row) => [1990, 2005].includes(row.card.year) && !row.path.toLowerCase().includes("midnight"),
  );
  expect(wanted.length).toBeGreaterThan(1);
  expect(result.total).toBe(wanted.length);
  expect(result.items).toHaveLength(1);
});

it("rejects incomplete conditions, impossible dates and broken saved groups", async () => {
  const catalogue = (await createSyntheticBackend(1).filterCatalogue?.("movies")) ?? [];
  const date = ruleFor("date_added");
  expect(ready({ ...date, values: ["2025-02-29"] }, catalogue)).toBe(false);
  expect(ready({ ...date, values: ["2024-02-29"] }, catalogue)).toBe(true);
  expect(ready({ ...date, op: "between", values: ["2024"] }, catalogue)).toBe(false);
  expect(ready(ruleFor("year"), catalogue)).toBe(false);
  expect(validGroups([[null]])).toBe(false);
  expect(validGroups([Array(33).fill(date)])).toBe(false);
  expect(validGroups([[date]])).toBe(true);
});

it.each([
  ["movies", "production_company", "North"],
  ["shows", "studio", "North Star"],
  ["movies", "cast", "Patel"],
  ["movies", "audio_language", "eng"],
  ["movies", "subtitle_language", "fra"],
  ["shows", "subtitle_format", "srt"],
  ["movies", "data_source", "Archive"],
  ["movies", "missing_artwork", "Poster"],
  ["movies", "missing_metadata", "Plot"],
] as const)("finds %s by %s and includes only matching rows", async (kind, id, value) => {
  const backend = createSyntheticBackend(300);
  const fields = (await backend.filterCatalogue?.(kind)) ?? [];
  const condition = { ...ruleFor(id), values: [value] };
  expect(ready(condition, fields)).toBe(true);
  const query = { kind, filters: [], search: "", sort: [] };
  const result = await backend.rows({ ...query, groups: [[condition]] }, 0, 1);
  const excluded = await backend.rows(
    { ...query, groups: [[{ ...condition, negated: true }]] },
    0,
    1,
  );
  expect(result.total).toBeGreaterThan(0);
  expect(excluded.total).toBeGreaterThan(0);
  expect(result.total + excluded.total).toBe((await backend.rows(query, 0, 1)).total);
});
