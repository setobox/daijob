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

const columns: { label: string; from: "before" | "after" | "merged"; other: "before" | "after" }[] =
  [
    { label: "已有", from: "before", other: "after" },
    { label: "新识别", from: "after", other: "before" },
    { label: "合并后", from: "merged", other: "before" },
  ];

export function ReviewDiff({
  previous,
  incoming,
  merged,
  library,
}: {
  previous: FactDraft;
  incoming: FactDraft;
  merged: FactDraft;
  library: FactLibrary;
}) {
  const fields = (library.types.find(({ type }) => type === incoming.type)?.fields ?? []).flatMap(
    (field) => {
      const before = fieldValues(previous, field, library);
      const after = fieldValues(incoming, field, library);
      const result = fieldValues(merged, field, library);
      if (!before.length && !after.length && !result.length) return [];
      return [{ key: field.key, label: field.label, before, after, merged: result }];
    },
  );
  return (
    <div
      className="mt-2 grid min-w-0 grid-cols-1 gap-3 py-2 sm:grid-cols-2 lg:grid-cols-3 text-ink"
      aria-label="重复事实对比"
    >
      {columns.map(({ label, from, other }) => (
        <div
          key={from}
          className={from === "merged" ? "min-w-0 sm:col-span-2 lg:col-span-1" : "min-w-0"}
        >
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
                        {from === "before" || field[other].some((value) => value.text === text) ? (
                          text
                        ) : (
                          <mark className="bg-accent-soft font-medium text-ink underline decoration-brand underline-offset-4">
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
