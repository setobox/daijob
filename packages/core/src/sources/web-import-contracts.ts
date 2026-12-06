import { z } from "zod";
import { IdSchema, RevisionSchema, TextSchema } from "../domain/revisions.ts";
import { FactDraftSchema } from "../profile/web-contracts.ts";
import { SourceCitationSchema } from "./contracts.ts";

export const importFileLimit = 20 * 1024 * 1024;
export const importFileCount = 10;
export const importExtensions = [".pdf", ".docx", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md"];
export const importStages = ["parse", "recognize", "generate", "deduplicate"] as const;
export type ImportStage = (typeof importStages)[number];
const stageTimes = z.partialRecord(z.enum(importStages), z.int().nonnegative()).optional();
export const ImportStartedSchema = z.object({ importId: z.uuid() });
export const ImportProgressSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("running"),
    stage: z.enum(importStages),
    detail: z.string().optional(),
    elapsedMs: stageTimes,
  }),
  z.object({ status: z.literal("ready"), count: z.int().nonnegative(), elapsedMs: stageTimes }),
  z.object({ status: z.literal("cancelled") }),
  z.object({
    status: z.literal("failed"),
    error: z.object({ code: z.string(), message: z.string() }),
  }),
]);
export type ImportProgress = z.infer<typeof ImportProgressSchema>;

const ImportDocumentSchema = z.object({
  id: IdSchema,
  name: z.string(),
  text: z.string(),
  attachment: z.enum(["image", "file"]).optional(),
});
const ImportSuggestionSchema = z.object({
  id: IdSchema,
  draft: FactDraftSchema,
  title: z.string(),
  citations: z.array(SourceCitationSchema),
  duplicates: z.array(
    z.object({
      id: IdSchema,
      title: z.string(),
      draft: FactDraftSchema,
      merged: FactDraftSchema,
    }),
  ),
  candidateCount: z.int().positive(),
});
export const ImportReviewViewSchema = z.object({
  progress: ImportProgressSchema,
  revision: RevisionSchema.nullable(),
  documents: z.array(ImportDocumentSchema),
  suggestions: z.array(ImportSuggestionSchema),
  questions: z.array(z.string()),
  submitted: z.boolean(),
  canRetry: z.boolean(),
  manual: z.boolean(),
});
export type ImportReviewView = z.infer<typeof ImportReviewViewSchema>;
export type ImportSuggestion = z.infer<typeof ImportSuggestionSchema>;
export type ImportDocument = z.infer<typeof ImportDocumentSchema>;
export const ImportDecisionSchema = z.discriminatedUnion("action", [
  z.strictObject({ id: IdSchema, action: z.literal("reject") }),
  z.strictObject({
    id: IdSchema,
    action: z.literal("accept"),
    mergeId: IdSchema.optional(),
    draft: FactDraftSchema.optional(),
  }),
]);
export type ImportDecision = z.infer<typeof ImportDecisionSchema>;
export const ImportSubmissionSchema = z.strictObject({
  revision: RevisionSchema,
  decisions: z.array(ImportDecisionSchema),
  acknowledged: z.boolean(),
});
export const ImportReceiptSchema = z.object({ factIds: z.array(IdSchema) });
export const ManualImportSchema = z.strictObject({
  revision: RevisionSchema.nullable(),
  sourceId: IdSchema,
  transcription: TextSchema.max(50_000).optional(),
  draft: FactDraftSchema,
});
