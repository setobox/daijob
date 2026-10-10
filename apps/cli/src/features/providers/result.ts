import { z } from "zod";
import { IdSchema, RevisionRefSchema, TextSchema } from "../../domain/revisions.ts";
import { ProfileContentSchema } from "../profile/contracts.ts";
import { ProfileChangeSchema } from "../proposals/contracts.ts";
import { SourceCitationSchema } from "../sources/contracts.ts";

export const CandidateSchema = z.strictObject({
  id: IdSchema,
  content: ProfileContentSchema,
  sources: z.array(SourceCitationSchema).min(1),
  reason: TextSchema,
  support: z.enum(["supported", "partial", "unverified"]),
});
export const ModelChangeSchema = z.strictObject({
  id: IdSchema,
  target: z.enum(["profile", "resume"]),
  change: ProfileChangeSchema,
  before: z.string(),
  reason: TextSchema,
  support: z.enum(["supported", "partial", "unverified"]),
});
export const ProviderResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("message"), text: TextSchema }),
  z.strictObject({
    kind: z.literal("extraction"),
    text: TextSchema,
    transcriptions: z.array(z.strictObject({ asset: RevisionRefSchema, text: TextSchema })),
    candidates: z.array(CandidateSchema),
    questions: z.array(TextSchema),
  }),
  z.strictObject({
    kind: z.literal("profile-plan"),
    text: TextSchema,
    changes: z.array(ModelChangeSchema),
    questions: z.array(TextSchema),
  }),
]);
export type ProviderResult = z.infer<typeof ProviderResultSchema>;

/** A complete JSON document is required; no prefix repair or permissive field defaults. */
export function parseProviderResult(text: string, purpose: ProviderResult["kind"]): ProviderResult {
  const result = ProviderResultSchema.parse(JSON.parse(text) as unknown);
  if (result.kind !== purpose) throw new Error("结果用途与请求不符");
  const ids =
    result.kind === "message"
      ? []
      : result.kind === "extraction"
        ? result.candidates.map((item) => item.id)
        : result.changes.map((item) => item.id);
  if (new Set(ids).size !== ids.length) throw new Error("结果项目标识重复");
  return result;
}
