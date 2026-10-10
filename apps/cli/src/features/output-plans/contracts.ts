import { z } from "zod";
import {
  IdSchema,
  InputSnapshotSchema,
  RevisionRefSchema,
  TextSchema,
  WorkspaceSchema,
  containsInput,
  workspaceMatchesInputs,
} from "../../domain/revisions.ts";

export const OutputEntrySchema = z.strictObject({
  id: IdSchema,
  text: TextSchema,
  facts: z.array(RevisionRefSchema).min(1),
  locked: z.boolean(),
});

/** Entry text is an output expression, never a new fact. Array order is rendering order. */
export const OutputPlanSchema = RevisionRefSchema.extend({
  kind: z.literal("output-plan"),
  workspace: WorkspaceSchema,
  inputs: InputSnapshotSchema,
  entries: z.array(OutputEntrySchema),
  template: RevisionRefSchema,
  state: z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("draft") }),
    z.strictObject({ status: z.literal("confirmed") }),
    z.strictObject({ status: z.literal("expired") }),
  ]),
}).superRefine((plan, ctx) => {
  if (!workspaceMatchesInputs(plan.workspace, plan.inputs)) {
    ctx.addIssue({ code: "custom", path: ["inputs"], message: "方案输入必须对应目标岗位" });
  }
  if (new Set(plan.entries.map((entry) => entry.id)).size !== plan.entries.length) {
    ctx.addIssue({ code: "custom", path: ["entries"], message: "方案条目 ID 不能重复" });
  }
  plan.entries.forEach((entry, index) => {
    if (new Set(entry.facts.map((fact) => fact.id)).size !== entry.facts.length) {
      ctx.addIssue({
        code: "custom",
        path: ["entries", index, "facts"],
        message: "同一条目不能重复引用资料",
      });
    }
    for (const fact of entry.facts) {
      if (!containsInput(plan.inputs, { kind: "profile", ...fact })) {
        ctx.addIssue({
          code: "custom",
          path: ["entries", index, "facts"],
          message: "表述必须引用方案输入中的资料修订",
        });
      }
    }
  });
  if (plan.state.status === "confirmed" && plan.entries.length === 0) {
    ctx.addIssue({ code: "custom", path: ["entries"], message: "空方案不能确认" });
  }
});
export type OutputPlan = z.infer<typeof OutputPlanSchema>;
