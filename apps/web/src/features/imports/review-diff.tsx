import type { FactDraft, FactLibrary } from "@daijob/core/schema";
import { formatMonth } from "../facts/fact-preview.tsx";

type Value = { text: string; key: string };
function fieldValues(
  draft: FactDraft,
  field: FactLibrary["types"][number]["fields"][number],
  library: FactLibrary,
): Value[] {
  if (field.kind === "items")
    return (draft.items[field.key] ?? []).flatMap((item) => {
      if (!item.text.trim()) return [];
      const attribution =
        item.attribution === "personal"
          ? "本人贡献 · "
          : item.attribution === "team"
            ? "团队成果 · "
            : "";
      return [{ key: item.id, text: attribution + item.text }];
    });
  const value = draft.fields[field.key];
  if (!value) return [];
  const text =
    field.kind === "month"
      ? formatMonth(value)
      : field.kind === "level"
        ? (library.skillLevels.find((option) => option.value === value)?.label ?? value)
        : field.kind === "boolean"
          ? value === "yes"
            ? "是"
            : "否"
          : field.key === "field"
            ? (library.personalFields.find((option) => option.value === value)?.label ?? value)
            : value;
  return [{ key: field.key, text }];
}

const columns: { label: string; from: "before" | "after"; other: "before" | "after" }[] = [
  { label: "已有", from: "before", other: "after" },
  { label: "新识别", from: "after", other: "before" },
];

export function ReviewDiff({
  previous,
  incoming,
  library,
}: {
  previous: FactDraft;
  incoming: FactDraft;
  library: FactLibrary;
}) {
  const fields = (library.types.find(({ type }) => type === incoming.type)?.fields ?? []).flatMap(
    (field) => {
      const before = fieldValues(previous, field, library);
      const after = fieldValues(incoming, field, library);
      if (!before.length && !after.length) return [];
      return [{ key: field.key, label: field.label, before, after }];
    },
  );
  return (
    <div
      className="mt-2 grid min-w-0 grid-cols-2 gap-3 rounded-control bg-panel p-3 text-ink"
      aria-label="重复事实对比"
    >
      {columns.map(({ label, from, other }) => (
        <div key={from} className="min-w-0">
          <h4 className="mb-2 border-b border-edge pb-1 text-xs font-semibold text-muted">
            {label}
          </h4>
          <dl className="grid gap-2">
            {fields.map((field) => (
              <div key={field.key} className="min-w-0">
                <dt className="text-xs text-muted">{field.label}</dt>
                <dd className="grid gap-1 wrap-anywhere whitespace-pre-wrap">
                  {field[from].length ? (
                    field[from].map(({ key, text }) => (
                      <div key={key}>
                        {field[other].some((value) => value.text === text) ? (
                          text
                        ) : (
                          <mark className="rounded-label bg-warning-soft px-0.5 text-warning">
                            {text}
                          </mark>
                        )}
                      </div>
                    ))
                  ) : (
                    <span className="text-xs text-muted">未填写</span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
