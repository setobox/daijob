import type { FactDraft, FactLibrary } from "@daijob/core/schema";
import { Badge } from "../../components/ui/badge.tsx";

const segmenter = new Intl.Segmenter("zh-CN");

export function Highlight({ text, terms }: { text: string; terms: readonly string[] }) {
  if (!terms.length || !text) return text;
  const pieces = Array.from(segmenter.segment(text), ({ segment }) => segment);
  const normalized = pieces.map((char) => char.normalize("NFKC").toLowerCase());
  const folded = normalized.join("");
  const pattern = terms
    .toSorted((left, right) => right.length - left.length)
    .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|");
  const hits = [...folded.matchAll(new RegExp(pattern, "gu"))];
  if (!hits.length) return text;
  let offset = 0;
  let match = 0;
  let start = 0;
  const output = [];
  for (const [index, char] of normalized.entries()) {
    const hit = hits[match];
    if (hit && offset + char.length > hit.index) {
      if (offset <= hit.index) {
        output.push(pieces.slice(start, index).join(""));
        start = index;
      }
      if (offset + char.length >= hit.index + hit[0].length) {
        output.push(
          <mark key={index} className="rounded-label bg-brand-soft text-brand-text">
            {pieces.slice(start, index + 1).join("")}
          </mark>,
        );
        start = index + 1;
        match++;
      }
    }
    offset += char.length;
  }
  return [...output, pieces.slice(start).join("")];
}

export function titleParts(draft: FactDraft, library: FactLibrary) {
  const { type, fields } = draft;
  const label = library.types.find((item) => item.type === type)?.label ?? "事实";
  if (type === "personal")
    return {
      title: library.personalFields.find((choice) => choice.value === fields.field)?.label ?? label,
    };
  const [title, detail] =
    type === "employment" ? [fields.role, fields.employer] : [fields.name, fields.role];
  return { title: title || detail || `新建${label}`, detail: title ? detail : undefined };
}

export function formatMonth(value: string) {
  return value.replace(/^(\d{4})[.-]?(\d{2})$/, "$1.$2");
}

export function FactPeriod({ draft, terms }: { draft: FactDraft; terms: readonly string[] }) {
  const { start, end, current, awardedAt } = draft.fields;
  const range = [formatMonth(start ?? ""), current === "yes" ? "至今" : formatMonth(end ?? "")]
    .filter(Boolean)
    .join(" – ");
  const display = range || formatMonth(awardedAt ?? "");
  return (
    display && (
      <span className="shrink-0 text-right text-xs text-muted tabular-nums">
        <Highlight text={display} terms={terms} />
      </span>
    )
  );
}

export function FactPreview({
  draft,
  library,
  terms,
}: {
  draft: FactDraft;
  library: FactLibrary;
  terms: readonly string[];
}) {
  const { fields, type } = draft;
  const level = library.skillLevels.find((choice) => choice.value === fields.level)?.label;
  const details = [
    fields.value,
    fields.industry,
    fields.department,
    fields.internship === "yes" && "实习",
    fields.degree,
    fields.major,
    fields.fullTime === "yes" ? "全日制" : fields.fullTime === "no" && "非全日制",
    level,
    fields.selfAssessment,
  ]
    .filter(Boolean)
    .join(" · ");
  const bullets =
    library.types
      .find((item) => item.type === type)
      ?.fields.flatMap((field) =>
        (draft.items[field.key] ?? []).filter((item) => item.text.trim()),
      ) ?? [];
  return (
    <>
      {details && (
        <p className="break-words whitespace-pre-wrap text-muted">
          <Highlight text={details} terms={terms} />
        </p>
      )}
      {bullets.length > 0 && (
        <ul className="mt-1 grid list-disc gap-1 pl-4 marker:text-muted">
          {bullets.map((item) => (
            <li key={item.id} className="break-words whitespace-pre-wrap">
              {item.attribution && (
                <span className="mr-2">
                  <Badge>{item.attribution === "team" ? "团队成果" : "本人贡献"}</Badge>
                </span>
              )}
              <Highlight text={item.text} terms={terms} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
