import { z } from "zod";
import {
  ConfirmedFactSchema,
  ProfileContentSchema,
  type ConfirmedFact,
  type ProfileContent,
} from "../profile/contracts.ts";
import type { SourceCitation } from "../sources/contracts.ts";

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
      return JSON.stringify(["employment", normalize(content.employer), normalize(content.role)]);
    case "project":
      return `project:${normalize(content.name)}`;
    case "skill":
      return `skill:${normalize(content.name)}`;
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
