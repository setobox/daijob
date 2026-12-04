import { z } from "zod";

export const IdSchema = z.string().trim().min(1);
export const TextSchema = z.string().refine((value) => value.trim().length > 0, "文本不能为空");
export const RevisionSchema = z
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER - 1);
export const RevisionRefSchema = z.strictObject({ id: IdSchema, revision: RevisionSchema });
export type RevisionRef = z.infer<typeof RevisionRefSchema>;

export const InputRefSchema = RevisionRefSchema.extend({
  kind: z.enum(["source", "profile", "job", "output-plan"]),
});
export type InputRef = z.infer<typeof InputRefSchema>;

export const InputSnapshotSchema = z.array(InputRefSchema).superRefine((refs, ctx) => {
  const keys = new Set<string>();
  refs.forEach((ref, index) => {
    const key = `${ref.kind}:${ref.id}`;
    if (keys.has(key)) {
      ctx.addIssue({ code: "custom", path: [index], message: "同一输入不能包含多个修订" });
    }
    keys.add(key);
  });
});
export type InputSnapshot = z.infer<typeof InputSnapshotSchema>;

export const WorkspaceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("general") }),
  z.strictObject({ kind: z.literal("job"), jobId: IdSchema }),
]);
export type Workspace = z.infer<typeof WorkspaceSchema>;

export function sameRevision(left: RevisionRef, right: RevisionRef): boolean {
  return left.id === right.id && left.revision === right.revision;
}

export function containsInput(inputs: InputSnapshot, expected: InputRef): boolean {
  return inputs.some((input) => input.kind === expected.kind && sameRevision(input, expected));
}

/** Only dependencies of this object matter; changes to unrelated objects do not expire it. */
export function inputsAreCurrent(expected: InputSnapshot, current: InputSnapshot): boolean {
  return expected.every((ref) => containsInput(current, ref));
}

export function workspaceMatchesInputs(workspace: Workspace, inputs: InputSnapshot): boolean {
  const jobs = inputs.filter((input) => input.kind === "job");
  return workspace.kind === "general"
    ? jobs.length === 0
    : jobs.length === 1 && jobs[0]?.id === workspace.jobId;
}
