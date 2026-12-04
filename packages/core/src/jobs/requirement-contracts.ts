import { z } from "zod";
import {
  IdSchema,
  RevisionRefSchema,
  TextSchema,
  InputSnapshotSchema,
  inputsAreCurrent,
} from "../domain/revisions.ts";

const DocumentRefSchema = RevisionRefSchema.extend({ kind: z.enum(["job", "source"]) });
export const RequirementSchema = z.strictObject({
  id: IdSchema,
  category: z.enum(["required", "preferred", "responsibility", "constraint"]),
  basis: z.enum(["explicit", "inferred"]),
  text: TextSchema,
  reason: TextSchema,
  citations: z
    .array(
      z.strictObject({
        document: DocumentRefSchema,
        start: z.int().nonnegative(),
        end: z.int().positive(),
        quote: TextSchema,
      }),
    )
    .min(1),
});
export type Requirement = z.infer<typeof RequirementSchema>;
export type RequirementDocument = {
  ref: z.infer<typeof DocumentRefSchema>;
  label: string;
  text: string;
};
export const RequirementsReviewSchema = z
  .strictObject({
    id: IdSchema,
    revision: z.int().positive(),
    job: RevisionRefSchema,
    inputs: InputSnapshotSchema,
    items: z.array(RequirementSchema),
    questions: z.array(TextSchema),
    submission: z.enum(["confirmed", "rejected"]).nullable().default(null),
  })
  .superRefine((review, ctx) => {
    if (
      new Set(review.items.map((item) => item.id)).size !== review.items.length ||
      !inputsAreCurrent([{ kind: "job", ...review.job }], review.inputs) ||
      review.inputs.filter((ref) => ref.kind === "job").length !== 1
    )
      ctx.addIssue({ code: "custom", message: "岗位要求计划归属或项目标识无效" });
  });
export type RequirementsReview = z.infer<typeof RequirementsReviewSchema>;
export const ConfirmedRequirementsSchema = z.strictObject({
  review: RevisionRefSchema,
  job: RevisionRefSchema,
  inputs: InputSnapshotSchema,
  status: z.enum(["confirmed", "stale"]),
  items: z.array(RequirementSchema),
});
