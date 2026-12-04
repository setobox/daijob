import { z } from "zod";
import { IdSchema, RevisionRefSchema, RevisionSchema, TextSchema } from "../domain/revisions.ts";
import { MessageContentSchema } from "../sources/asset-contracts.ts";

import { ConfirmedRequirementsSchema } from "./requirement-contracts.ts";

/** Saved JD text is explicitly reviewed by the user; original material stays immutable. */
export const JobSchema = RevisionRefSchema.extend({
  kind: z.literal("job"),
  sessionId: IdSchema,
  requirements: ConfirmedRequirementsSchema.nullable().default(null),
  name: TextSchema,
  jd: z
    .strictObject({
      text: TextSchema,
      material: MessageContentSchema.min(1),
      transcriptions: z.array(RevisionRefSchema),
    })
    .nullable(),
});
export type Job = z.infer<typeof JobSchema>;
export const JobEditSchema = JobSchema.pick({ name: true, jd: true });
export const JobDraftDataSchema = z.strictObject({
  name: z.string(),
  text: z.string(),
  expectedRevision: RevisionSchema.nullable(),
  original: JobSchema.shape.jd,
});
export type JobDraftData = z.infer<typeof JobDraftDataSchema>;
