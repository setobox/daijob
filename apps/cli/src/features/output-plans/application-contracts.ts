import { z } from "zod";
import { IdSchema, RevisionSchema } from "../../domain/revisions.ts";
import { SuggestionReviewSchema } from "../jobs/suggestions.ts";
import { InteractionSchema } from "../sessions/contracts.ts";
export const ApplicationSchema = z.strictObject({
  id: IdSchema,
  basePlanRevision: RevisionSchema,
  review: SuggestionReviewSchema,
  panel: InteractionSchema,
  appliedRevision: RevisionSchema.nullable(),
});
export type Application = z.infer<typeof ApplicationSchema>;
export const ConfirmationSchema = z.strictObject({
  id: IdSchema,
  basePlanRevision: RevisionSchema,
  panel: InteractionSchema,
  confirmedRevision: RevisionSchema.nullable(),
});
export type Confirmation = z.infer<typeof ConfirmationSchema>;
