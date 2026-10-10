import { z } from "zod";
import {
  IdSchema,
  InputSnapshotSchema,
  RevisionRefSchema,
  containsInput,
} from "../../domain/revisions.ts";
import { ProfileContentSchema } from "../profile/contracts.ts";
import { SourceCitationSchema } from "../sources/contracts.ts";

const proposedContent = {
  after: ProfileContentSchema,
  sources: z.array(SourceCitationSchema).min(1),
};
export const ProfileChangeSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("create"), targetId: IdSchema, ...proposedContent }),
  z.strictObject({ type: z.literal("update"), target: RevisionRefSchema, ...proposedContent }),
]);

export const ProposalSchema = RevisionRefSchema.extend({
  kind: z.literal("profile-change-proposal"),
  origin: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("user") }),
    z.strictObject({ kind: z.literal("ai"), taskId: IdSchema, attemptId: IdSchema }),
  ]),
  inputs: InputSnapshotSchema,
  change: ProfileChangeSchema,
  state: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("pending") }),
    z.strictObject({ status: z.literal("confirmed"), applied: RevisionRefSchema }),
    z.strictObject({ status: z.literal("rejected") }),
    z.strictObject({ status: z.literal("expired") }),
  ]),
}).superRefine((proposal, ctx) => {
  const { change } = proposal;
  if (
    change.type === "update" &&
    !containsInput(proposal.inputs, { kind: "profile", ...change.target })
  ) {
    ctx.addIssue({ code: "custom", path: ["inputs"], message: "更新提案必须记录目标资料修订" });
  }
  if (
    change.type === "create" &&
    proposal.inputs.some((ref) => ref.kind === "profile" && ref.id === change.targetId)
  ) {
    ctx.addIssue({ code: "custom", path: ["inputs"], message: "新建提案的目标必须尚不存在" });
  }
  change.sources.forEach((citation, index) => {
    if (!containsInput(proposal.inputs, { kind: "source", ...citation.source })) {
      ctx.addIssue({
        code: "custom",
        path: ["change", "sources", index],
        message: "提案必须记录来源修订",
      });
    }
  });
  if (proposal.state.status === "confirmed") {
    const id = change.type === "create" ? change.targetId : change.target.id;
    const revision = change.type === "create" ? 1 : change.target.revision + 1;
    if (proposal.state.applied.id !== id || proposal.state.applied.revision !== revision) {
      ctx.addIssue({
        code: "custom",
        path: ["state", "applied"],
        message: "确认结果必须对应目标的下一修订",
      });
    }
  }
});
export type Proposal = z.infer<typeof ProposalSchema>;
