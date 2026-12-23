import { useQuery } from "@tanstack/react-query";
import { ListFilter, X } from "lucide-react";
import { useState } from "react";

import { Button } from "../../components/Button";
import { Chip } from "../../components/Chip";
import { Dialog } from "../../components/Dialog";
import { Field } from "../../components/Field";
import { IconButton } from "../../components/IconButton";
import { Select } from "../../components/Select";
import { t } from "../../i18n/catalog";
import { MAX_RULES, ready, ruleFor } from "./filterGroups";
import { currentLibraryBackend } from "./libraryBackend";
import type { FilterDef, LibraryFacet, LibraryQuery } from "./libraryBackend";

interface Props {
  query: LibraryQuery;
  onApply: (groups: LibraryFacet[][]) => void;
}

function Rule({
  rule,
  fields,
  query,
  onChange,
  onRemove,
}: {
  rule: LibraryFacet;
  fields: readonly FilterDef[];
  query: LibraryQuery;
  onChange: (value: LibraryFacet) => void;
  onRemove: () => void;
}) {
  const field = fields.find(({ id }) => id === rule.id);
  const values = useQuery({
    queryKey: ["library", "builder-values", query.kind, rule.id],
    queryFn: () =>
      currentLibraryBackend().facetValues?.(
        { kind: query.kind, filters: [], sort: [], search: "" },
        rule.id,
      ) ?? Promise.resolve([]),
    enabled: field?.kind === "multi",
    staleTime: 30000,
  });
  const numeric = field?.kind === "number";
  const date = field?.kind === "date";
  const first = rule.values[0] ?? "";
  const selected = values.data?.some((entry) => entry.value === first);
  const patch = (change: Partial<LibraryFacet>) => onChange({ ...rule, ...change });
  const input = (upper: boolean) => (
    <Field
      aria-label={t(upper ? "library.rules.upper" : "library.rules.value")}
      className="min-w-0 grow basis-28"
      placeholder={date ? "YYYY-MM-DD" : (field?.unit ?? undefined)}
      type={numeric ? "number" : "text"}
      step={numeric ? "any" : undefined}
      value={
        numeric
          ? ((upper ? rule.number2 : rule.number) ?? "")
          : upper
            ? (rule.values[1] ?? "")
            : first
      }
      onChange={(event) => {
        const { value, valueAsNumber } = event.target;
        if (numeric)
          patch({
            [upper ? "number2" : "number"]: Number.isFinite(valueAsNumber) ? valueAsNumber : null,
          });
        else patch({ values: upper ? [first, value] : [value, ...rule.values.slice(1)] });
      }}
    />
  );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Select
          aria-label={t("library.rules.field")}
          className="min-w-0! flex-1"
          value={rule.id}
          options={[
            { value: "", label: t("library.rules.choose") },
            ...fields.map(({ id, label, unit }) => ({
              value: id,
              label: unit ? `${label} (${unit})` : label,
            })),
          ]}
          onValueChange={(id) => onChange(ruleFor(id))}
        />
        <Button
          size="sm"
          variant={rule.negated ? "primary" : "default"}
          aria-pressed={rule.negated}
          onClick={() => patch({ negated: !rule.negated })}
        >
          {t("library.rules.not")}
        </Button>
        <IconButton icon={X} aria-label={t("library.rules.remove")} onClick={onRemove} />
      </div>
      {field && field.kind !== "flag" && (
        <div className="flex flex-wrap items-center gap-2">
          {(numeric || date) && (
            <Select
              className="w-24 min-w-0!"
              aria-label={t("library.rules.operator")}
              value={rule.op}
              options={[
                { value: "eq", label: "=" },
                { value: "lt", label: "<" },
                { value: "le", label: "≤" },
                { value: "gt", label: ">" },
                { value: "ge", label: "≥" },
                { value: "between", label: t("library.rules.between") },
              ]}
              onValueChange={(op) => patch({ op: op as LibraryFacet["op"] })}
            />
          )}
          {field.kind === "multi" ? (
            values.isError ? (
              <Button onClick={() => void values.refetch()}>{t("library.rules.retry")}</Button>
            ) : (
              <Select
                aria-label={t("library.rules.value")}
                className="w-full min-w-0!"
                value={first}
                options={[
                  {
                    value: "",
                    label: t(
                      values.isPending ? "library.rules.loading" : "library.rules.chooseValue",
                    ),
                  },
                  ...(!selected && first ? [{ value: first, label: first }] : []),
                  ...(values.data ?? []).map(({ value, label, count }) => ({
                    value,
                    label: `${label} (${count})`,
                  })),
                ]}
                onValueChange={(value) => patch({ values: [value] })}
              />
            )
          ) : (
            input(false)
          )}
          {(numeric || date) && rule.op === "between" && input(true)}
        </div>
      )}
      {rule.id && !field && (
        <span role="alert" className="text-danger">
          {t("library.rules.unavailable")}
        </span>
      )}
    </div>
  );
}

export function AdvancedFilters({ query, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<LibraryFacet[][]>([]);
  const catalogue = useQuery({
    queryKey: ["library", "filter-catalogue", query.kind],
    queryFn: () => currentLibraryBackend().filterCatalogue?.(query.kind) ?? Promise.resolve([]),
    enabled: open,
    staleTime: Infinity,
  });
  const active = query.groups?.flat().length ?? 0;
  const fields = catalogue.data ?? [];
  const canAdd = groups.flat().length < MAX_RULES;
  function apply(next: LibraryFacet[][]) {
    onApply(next);
    setOpen(false);
  }
  return (
    <Dialog
      className="w-[540px]"
      open={open}
      onOpenChange={(next) => {
        if (next) setGroups(query.groups?.length ? query.groups : [[ruleFor("")]]);
        setOpen(next);
      }}
      title={t("library.rules.title")}
      description={t("library.rules.description")}
      trigger={
        <Chip
          aria-label={t("library.rules.title")}
          className={active === 0 ? "border-line-edge! bg-surface-card text-text" : undefined}
          icon={ListFilter}
          active={active > 0}
          count={active || undefined}
        >
          {t("library.rules.label")}
        </Chip>
      }
      footer={
        <>
          <Button variant="ghost" onClick={() => apply([])}>
            {t("library.rules.clear")}
          </Button>
          <Button onClick={() => setOpen(false)}>{t("library.rules.cancel")}</Button>
          <Button
            variant="primary"
            disabled={!groups.flat().every((rule) => ready(rule, fields))}
            onClick={() => apply(groups)}
          >
            {t("library.rules.apply")}
          </Button>
        </>
      }
    >
      {catalogue.isError ? (
        <Button onClick={() => void catalogue.refetch()}>{t("library.rules.retry")}</Button>
      ) : catalogue.isPending ? (
        <p role="status">{t("library.rules.loading")}</p>
      ) : (
        <div className="flex max-h-[52vh] flex-col gap-2 overflow-y-auto">
          {groups.map((group, index) => {
            function update(next: LibraryFacet[]) {
              setGroups(
                groups
                  .map((old, i) => (index === i ? next : old))
                  .filter((entry) => entry.length > 0),
              );
            }
            return (
              <div key={index}>
                {index > 0 && (
                  <div className="mb-2 text-center text-text-2">{t("library.rules.and")}</div>
                )}
                <div className="flex flex-col gap-2 rounded-(--r-6) border border-solid border-line-section bg-surface-card p-2.5">
                  {group.map((rule, i) => (
                    <div key={i}>
                      {i > 0 && <div className="mb-2 text-text-2">{t("library.rules.or")}</div>}
                      <Rule
                        rule={rule}
                        fields={fields}
                        query={query}
                        onChange={(value) =>
                          update(group.map((entry, j) => (i === j ? value : entry)))
                        }
                        onRemove={() => update(group.filter((_, j) => i !== j))}
                      />
                    </div>
                  ))}
                  <Button
                    className="self-start"
                    size="sm"
                    variant="ghost"
                    disabled={!canAdd}
                    onClick={() => update([...group, ruleFor("")])}
                  >
                    {t("library.rules.alternative")}
                  </Button>
                </div>
              </div>
            );
          })}
          <Button
            className="self-start"
            disabled={!canAdd}
            onClick={() => setGroups([...groups, [ruleFor("")]])}
          >
            {t("library.rules.add")}
          </Button>
        </div>
      )}
    </Dialog>
  );
}
