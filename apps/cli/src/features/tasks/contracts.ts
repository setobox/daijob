import { z } from "zod";
import {
  IdSchema,
  InputSnapshotSchema,
  RevisionRefSchema,
  WorkspaceSchema,
  workspaceMatchesInputs,
} from "../../domain/revisions.ts";
import { ProviderSnapshotSchema } from "../providers/contracts.ts";

export const TaskResultSchema = RevisionRefSchema.extend({
  kind: z.enum([
    "message",
    "profile-change-proposal",
    "output-plan",
    "job-requirements-review",
    "job-suggestions-review",
  ]),
});
const FailureCodeSchema = z.enum([
  "timeout",
  "authentication",
  "rate-limit",
  "unsupported-capability",
  "invalid-result",
  "provider-error",
]);
export const TaskStateSchema = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("queued") }),
  z.strictObject({ status: z.literal("running") }),
  z.strictObject({ status: z.literal("succeeded"), result: TaskResultSchema }),
  z.strictObject({ status: z.literal("failed"), code: FailureCodeSchema }),
  z.strictObject({ status: z.literal("cancelled") }),
  z.strictObject({ status: z.literal("interrupted") }),
  z.strictObject({ status: z.literal("expired"), previousResult: TaskResultSchema.optional() }),
]);

export const TaskSchema = RevisionRefSchema.extend({
  kind: z.literal("task"),
  purpose: z.enum([
    "conversation",
    "profile-proposal",
    "output-plan",
    "job-requirements",
    "job-suggestions",
  ]),
  owner: z.strictObject({ sessionId: IdSchema, workspace: WorkspaceSchema }),
  inputs: InputSnapshotSchema,
  provider: ProviderSnapshotSchema,
  attemptId: IdSchema,
  previousAttemptIds: z.array(IdSchema),
  lastSequence: z.int().nonnegative(),
  state: TaskStateSchema,
}).superRefine((task, ctx) => {
  if (
    ["job-requirements", "job-suggestions"].includes(task.purpose) &&
    task.owner.workspace.kind !== "job"
  )
    ctx.addIssue({ code: "custom", path: ["owner"], message: "岗位要求任务必须属于岗位工作区" });
  const attempts = [...task.previousAttemptIds, task.attemptId];
  if (new Set(attempts).size !== attempts.length) {
    ctx.addIssue({ code: "custom", path: ["attemptId"], message: "执行身份不能复用" });
  }
  if (!workspaceMatchesInputs(task.owner.workspace, task.inputs)) {
    ctx.addIssue({ code: "custom", path: ["inputs"], message: "输入必须属于任务的岗位工作区" });
  }
  if (task.state.status === "queued" && task.lastSequence !== 0) {
    ctx.addIssue({ code: "custom", path: ["lastSequence"], message: "未开始的执行不能有事件序号" });
  }
  if (["running", "succeeded"].includes(task.state.status) && task.lastSequence === 0) {
    ctx.addIssue({ code: "custom", path: ["lastSequence"], message: "已开始的执行必须有事件序号" });
  }
  if (task.state.status === "succeeded" && !resultMatchesPurpose(task.purpose, task.state.result)) {
    ctx.addIssue({ code: "custom", path: ["state", "result"], message: "结果类型与任务用途不符" });
  }
  if (
    task.state.status === "expired" &&
    task.state.previousResult &&
    !resultMatchesPurpose(task.purpose, task.state.previousResult)
  ) {
    ctx.addIssue({
      code: "custom",
      path: ["state", "previousResult"],
      message: "历史结果类型与任务用途不符",
    });
  }
});
export type Task = z.infer<typeof TaskSchema>;

export function resultMatchesPurpose(
  purpose: Task["purpose"],
  result: z.infer<typeof TaskResultSchema>,
): boolean {
  return (
    result.kind ===
    (purpose === "conversation"
      ? "message"
      : purpose === "profile-proposal"
        ? "profile-change-proposal"
        : purpose === "job-requirements"
          ? "job-requirements-review"
          : purpose === "job-suggestions"
            ? "job-suggestions-review"
            : "output-plan")
  );
}

const eventIdentity = { taskId: IdSchema, attemptId: IdSchema, sequence: z.int().positive() };
export const TaskEventSchema = z.discriminatedUnion("type", [
  z.strictObject({ ...eventIdentity, type: z.literal("started") }),
  z.strictObject({ ...eventIdentity, type: z.literal("progress"), text: z.string() }),
  z.strictObject({ ...eventIdentity, type: z.literal("succeeded"), result: TaskResultSchema }),
  z.strictObject({ ...eventIdentity, type: z.literal("failed"), code: FailureCodeSchema }),
]);
export type TaskEvent = z.infer<typeof TaskEventSchema>;
