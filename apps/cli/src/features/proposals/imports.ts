import { z } from "zod";
import {
  ConfirmedFactSchema,
  ProfileContentSchema,
  type ConfirmedFact,
  type ProfileContent,
} from "../profile/contracts.ts";
import type { SourceCitation } from "../sources/contracts.ts";
import { isModern, contentFromDraft, draftFromFact } from "../profile/document.ts";

export const ImportReviewSchema = z.strictObject({
  batchId: z.string().min(1),
  manual: z.boolean(),
  matches: z.array(
    z.strictObject({
      itemId: z.string().min(1),
      candidateIds: z.array(z.string().min(1)).min(1),
      facts: z.array(ConfirmedFactSchema),
    }),
  ),
});
export type ImportReview = z.infer<typeof ImportReviewSchema>;

/** Conservative identity matching; a match is a suggestion, never consent. */
export function importIdentity(content: ProfileContent): string {
  const normalize = (text: string) =>
    text.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  switch (content.type) {
    case "personal":
      return `personal:${content.field}`;
    case "employment":
      return JSON.stringify([
        "employment",
        normalize(content.employer),
        normalize(content.role ?? ""),
      ]);
    case "project":
      return `project:${normalize(content.name)}`;
    case "skill":
      return `skill:${normalize(content.name)}`;
    case "education":
      return JSON.stringify([
        "education",
        normalize(content.name),
        normalize(content.degree ?? ""),
        normalize(content.major ?? ""),
      ]);
    case "certificate":
      return JSON.stringify(["certificate", normalize(content.name), content.awardedAt ?? ""]);
  }
}
export function duplicateFacts(content: ProfileContent, facts: ConfirmedFact[]): ConfirmedFact[] {
  return facts.filter(
    (fact) => fact.status === "active" && importIdentity(fact.content) === importIdentity(content),
  );
}
/** Keep both assertions visible. Conflicting values require the user's final edit. */
export function mergeImportContent(before: ProfileContent, after: ProfileContent): ProfileContent {
  if (before.type !== after.type || importIdentity(before) !== importIdentity(after))
    throw new Error("不能合并不同资料对象");
  if (isModern(before) || isModern(after)) {
    const draft = (content: ProfileContent) =>
      draftFromFact({
        id: "merge",
        revision: 1,
        kind: "confirmed-fact",
        status: "active",
        content,
        sources: [],
      });
    const original = draft(before);
    const incoming = draft(after);
    // Periods describe one interval. Never combine half of an incoming interval
    // with an unrelated old endpoint; both versions remain visible in review.
    if (["start", "end", "current"].some((key) => incoming.fields[key] !== undefined))
      for (const key of ["start", "end", "current"]) delete original.fields[key];
    for (const [key, value] of Object.entries(incoming.fields)) {
      const old = original.fields[key];
      if (["field", "name", "employer"].includes(key)) continue;
      original.fields[key] =
        old &&
        old !== value &&
        !["level", "start", "end", "current", "fullTime", "internship", "awardedAt"].includes(key)
          ? [...new Set([...old.split("\n"), ...value.split("\n")])].join("\n")
          : value;
    }
    if (original.fields.current === "yes") delete original.fields.end;
    for (const [key, items] of Object.entries(incoming.items)) {
      const merged = [...(original.items[key] ?? [])];
      for (const item of items)
        if (
          !merged.some(
            (existing) => existing.text === item.text && existing.attribution === item.attribution,
          )
        )
          merged.push({ ...item, id: `merge/${key}/${merged.length}` });
      original.items[key] = merged;
    }
    return contentFromDraft(original);
  }
  const values: Record<string, unknown> = { ...before };
  const identities = new Set(["type", "field", "name", "employer", "role"]);
  for (const [key, value] of Object.entries(after)) {
    if (value === undefined || identities.has(key)) continue;
    const previous = values[key];
    values[key] =
      typeof previous === "string" && previous !== value
        ? [...new Set([...previous.split("\n"), ...String(value).split("\n")])].join("\n")
        : value;
  }
  // Project roles are descriptive, unlike employment roles which identify an appointment.
  if (before.type === "project" && after.type === "project" && after.role)
    values.role =
      before.role && before.role !== after.role ? `${before.role}\n${after.role}` : after.role;
  return ProfileContentSchema.parse(values);
}
export function combinedCitations(...lists: SourceCitation[][]): SourceCitation[] {
  return Array.from(
    new Map(lists.flat().map((citation) => [JSON.stringify(citation), citation])).values(),
  );
}
export const importDecisionId = (itemId: string) => `import-decision/${itemId}`;
