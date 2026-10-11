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
