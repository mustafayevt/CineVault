import type { FilterDef, LibraryFacet } from "./libraryBackend";

export const MAX_RULES = 32;

export function ruleFor(id: string): LibraryFacet {
  return { id, op: "eq", mode: "any", negated: false, values: [], number: null, number2: null };
}

function validDate(text: string) {
  if (!/^\d{4}(-\d{2}(-\d{2})?)?$/.test(text)) return false;
  const date = new Date(text);
  return !Number.isNaN(date.valueOf()) && date.toISOString().startsWith(text);
}

export function ready(rule: LibraryFacet, fields: readonly FilterDef[]) {
  const field = fields.find(({ id }) => id === rule.id);
  if (!field) return false;
  switch (field.kind) {
    case "flag":
      return true;
    case "date":
      return (
        validDate(rule.values[0] ?? "") &&
        (rule.op !== "between" || validDate(rule.values[1] ?? ""))
      );
    case "number":
      return (
        Number.isFinite(rule.number) && (rule.op !== "between" || Number.isFinite(rule.number2))
      );
    default:
      return rule.values.length > 0 && rule.values.every((value) => value.trim() !== "");
  }
}

export function validGroups(groups: unknown): groups is LibraryFacet[][] {
  if (!Array.isArray(groups) || groups.length > MAX_RULES) return false;
  let count = 0;
  return groups.every(
    (group: unknown) =>
      Array.isArray(group) &&
      group.length > 0 &&
      group.every(
        (rule: LibraryFacet) =>
          ++count <= MAX_RULES &&
          rule &&
          typeof rule.id === "string" &&
          typeof rule.negated === "boolean" &&
          (rule.mode === "any" || rule.mode === "all") &&
          ["lt", "le", "eq", "ge", "gt", "between"].includes(rule.op) &&
          Array.isArray(rule.values) &&
          rule.values.length <= MAX_RULES &&
          rule.values.every((value) => typeof value === "string") &&
          [rule.number, rule.number2].every((value) => value === null || Number.isFinite(value)),
      ),
  );
}
