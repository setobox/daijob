import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  IdSchema,
  RevisionSchema,
  WorkspaceSchema,
  InputSnapshotSchema,
} from "../domain/revisions.ts";
import { InteractionPlanSchema, type Interaction, validAnswer } from "../interaction/plan.ts";
import { TaskSchema } from "../tasks/contracts.ts";
import { restoreTask } from "../tasks/lifecycle.ts";
import { graphemes } from "../interaction/editor.ts";
import { MessageContentSchema } from "../sources/assets.ts";
import { ExecutionMetadataSchema } from "../tasks/execution.ts";
import { ExtractionIntentSchema, ExtractionBatchSchema } from "../sources/extraction.ts";
import { ProfileReviewSchema, reviewedProposals } from "../proposals/review.ts";
import { JobDraftDataSchema } from "../jobs/contracts.ts";

import { RequirementsReviewSchema } from "../jobs/requirements.ts";
import { SuggestionReviewSchema, selectedSuggestions } from "../jobs/suggestions.ts";
import { SourceSchema } from "../sources/contracts.ts";
import { RevisionRefSchema } from "../domain/revisions.ts";
import { ProfileContentSchema } from "../profile/contracts.ts";

const EditorSchema = z
  .strictObject({
    text: z.string(),
    cursor: z.int().nonnegative(),
    anchor: z.int().nonnegative().optional(),
  })
  .refine(
    (value) =>
      value.cursor <= graphemes(value.text).length &&
      (value.anchor ?? 0) <= graphemes(value.text).length,
  )
  .transform(({ text, cursor, anchor }) => ({
    text,
    cursor,
    ...(anchor === undefined ? {} : { anchor }),
  }));
const AnswerSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("choice"), ids: z.array(IdSchema), supplement: z.string() }),
  z.strictObject({ kind: z.literal("text"), text: z.string() }),
  z.strictObject({
    kind: z.literal("change"),
    decision: z.enum(["accept", "edit", "exclude"]),
    text: z.string(),
    content: ProfileContentSchema.optional(),
  }),
]);
export const InteractionSchema = z
  .strictObject({
    plan: InteractionPlanSchema,
    progress: z.record(
      IdSchema,
      z.strictObject({
        answer: AnswerSchema.nullable(),
        editor: EditorSchema,
        editing: z.boolean(),
        control: z.int().min(-1),
        top: z.int().nonnegative(),
        changed: z.boolean(),
        sourceOpen: z.boolean(),
        sourceTop: z.int().nonnegative(),
        editorTop: z.int().nonnegative().nullable(),
      }),
    ),
    index: z.int().nonnegative(),
    summaryRevision: RevisionSchema,
    status: z.enum(["pending", "completed", "abandoned"]),
    removed: z.array(z.string()),
    error: z.string(),
    summaryTop: z.int().nonnegative(),
    summaryControl: z.int().min(-1),
    abandoning: z.boolean(),
  })
  .superRefine((state, ctx) => {
    const ids = state.plan.questions.map((question) => question.id);
    if (
      state.index > ids.length ||
      state.summaryRevision > state.plan.revision ||
      Object.keys(state.progress).length !== ids.length ||
      ids.some((id) => !state.progress[id])
    )
      ctx.addIssue({ code: "custom", message: "面板题目或版本无效" });
    for (const question of state.plan.questions) {
      const progress = state.progress[question.id];
      if (progress?.answer && !validAnswer(question, progress.answer))
        ctx.addIssue({ code: "custom", message: "面板答案无效" });
    }
  });
// Keep the runtime contract checked against the persistent schema.
export const parseInteraction = (value: unknown): Interaction => InteractionSchema.parse(value);
export const JobFollowupSchema = z.strictObject({
  id: IdSchema,
  revision: RevisionSchema,
  suggestion: RevisionRefSchema,
  suspended: InteractionSchema,
  collection: InteractionSchema,
  sources: z.array(SourceSchema),
  profile: RevisionRefSchema.nullable(),
});
export const HistorySchema = z
  .array(z.string().refine((text) => Boolean(text.trim())))
  .max(100)
  .refine((entries) => entries.every((text, index) => index === 0 || entries[index - 1] !== text));
export const SessionSchema = z
  .strictObject({
    id: IdSchema,
    revision: RevisionSchema,
    workspace: WorkspaceSchema,
    messages: z
      .array(
        z.strictObject({
          id: IdSchema,
          role: z.enum(["user", "assistant", "system"]),
          text: z.string(),
          inputs: InputSnapshotSchema,
          discussionId: IdSchema.nullable(),
          content: MessageContentSchema.optional(),
        }),
      )
      .transform((messages) =>
        messages.map((message) => ({
          ...message,
          content: message.content ?? [
            { kind: "text" as const, text: message.text, importMethod: "typed" as const },
          ],
        })),
      ),
    tasks: z.array(
      z.strictObject({
        task: TaskSchema,
        text: z.string(),
        viewOwner: z.string(),
        execution: ExecutionMetadataSchema.optional(),
      }),
    ),
    interaction: InteractionSchema.nullable(),
    history: HistorySchema,
    discussionHistories: z.record(IdSchema, HistorySchema),
    extractionIntent: ExtractionIntentSchema.nullable().default(null),
    extractions: z.array(ExtractionBatchSchema).default([]),
    profileReview: ProfileReviewSchema.nullable().default(null),
    requirementsReview: RequirementsReviewSchema.nullable().default(null),
    suggestionReview: SuggestionReviewSchema.nullable().default(null),
    jobFollowup: JobFollowupSchema.nullable().default(null),
    jobDraft: JobDraftDataSchema.nullable().default(null),
    draftContent: MessageContentSchema.default([]),
    resumeImport: z.strictObject({ sources: z.array(RevisionRefSchema).min(1) }).optional(),
  })
  .superRefine((session, ctx) => {
    const followup = session.jobFollowup;
    if (followup) {
      const review = session.suggestionReview;
      const active = session.interaction;
      if (
        !review ||
        session.workspace.kind !== "job" ||
        review.submission ||
        followup.suggestion.id !== review.id ||
        followup.suggestion.revision !== review.revision ||
        followup.suspended.plan.id !== review.id ||
        followup.suspended.plan.revision !== review.revision ||
        followup.suspended.status !== "pending" ||
        followup.id !== followup.collection.plan.id ||
        followup.collection.plan.target.kind !== "profile" ||
        followup.collection.status !== "pending" ||
        new Set(followup.sources.map((s) => s.id)).size !== followup.sources.length ||
        followup.sources.some((s) => s.origin.kind !== "user-statement") ||
        (followup.profile
          ? !session.profileReview ||
            session.profileReview.target !== "profile" ||
            session.profileReview.id !== followup.profile.id ||
            session.profileReview.revision !== followup.profile.revision ||
            active?.plan.id !== followup.profile.id ||
            active.plan.revision !== followup.profile.revision
          : active?.plan.id !== followup.id ||
            JSON.stringify(active) !== JSON.stringify(followup.collection))
      )
        ctx.addIssue({ code: "custom", message: "补充事实的原岗位、计划或返回进度无效" });
    }
    const suggestions = session.suggestionReview;
    if (suggestions) {
      if (session.workspace.kind !== "job" || session.workspace.jobId !== suggestions.job.id)
        ctx.addIssue({ code: "custom", message: "岗位建议归属无效" });
      if (suggestions.submission && session.interaction?.plan.id === suggestions.id) {
        if (
          session.interaction.status !==
          (suggestions.submission.status === "prepared" ? "completed" : "abandoned")
        )
          ctx.addIssue({ code: "custom", message: "建议审阅状态无效" });
        if (suggestions.submission.status === "prepared")
          try {
            if (
              JSON.stringify(
                selectedSuggestions(suggestions, session.interaction, suggestions.inputs),
              ) !== JSON.stringify(suggestions.submission.selected)
            )
              ctx.addIssue({ code: "custom", message: "建议选择记录与最终文案不一致" });
          } catch {
            ctx.addIssue({ code: "custom", message: "建议选择记录无效" });
          }
      }
    }
    const requirements = session.requirementsReview;
    if (
      requirements &&
      (session.workspace.kind !== "job" ||
        session.workspace.jobId !== requirements.job.id ||
        (requirements.submission &&
          session.interaction?.plan.id === requirements.id &&
          session.interaction.status !==
            (requirements.submission === "confirmed" ? "completed" : "abandoned")))
    )
      ctx.addIssue({ code: "custom", message: "岗位要求计划归属或提交状态无效" });
    const review = session.profileReview;
    if (
      review?.submission &&
      session.interaction?.plan.id === review.id &&
      (session.interaction.plan.revision !== review.revision ||
        session.interaction.status !==
          (review.submission.status === "confirmed" ? "completed" : "abandoned"))
    )
      ctx.addIssue({ code: "custom", message: "提交记录与面板状态不一致" });
    if (review?.submission?.status === "confirmed" && session.interaction?.plan.id === review.id) {
      try {
        const retained = reviewedProposals(
          review,
          { ...session.interaction, status: "pending" },
          review.inputs,
        );
        for (const proposal of review.submission.proposals) {
          const selected = retained.find((item) => item.id === proposal.id);
          if (
            (proposal.state.status === "confirmed") !== Boolean(selected) ||
            (selected &&
              JSON.stringify({
                ...proposal,
                revision: selected.revision,
                state: selected.state,
              }) !== JSON.stringify(selected))
          )
            ctx.addIssue({ code: "custom", message: "提交记录与最终选择不一致" });
        }
      } catch {
        ctx.addIssue({ code: "custom", message: "已提交计划的审阅选择无效" });
      }
    }
    if (
      new Set(session.messages.map((message) => message.id)).size !== session.messages.length ||
      new Set(session.tasks.map((value) => value.task.id)).size !== session.tasks.length ||
      session.tasks.some(
        (value) =>
          value.task.owner.sessionId !== session.id ||
          JSON.stringify(value.task.owner.workspace) !== JSON.stringify(session.workspace),
      )
    )
      ctx.addIssue({ code: "custom", message: "消息或任务归属无效" });
  });
export type Session = z.infer<typeof SessionSchema>;
export function newSession(): Session {
  return {
    id: randomUUID(),
    revision: 1,
    workspace: { kind: "general" },
    messages: [],
    tasks: [],
    interaction: null,
    history: [],
    discussionHistories: {},
    extractionIntent: null,
    extractions: [],
    profileReview: null,
    requirementsReview: null,
    suggestionReview: null,
    jobFollowup: null,
    jobDraft: null,
    draftContent: [],
  };
}
export function restoreSession(session: Session): Session {
  return {
    ...session,
    tasks: session.tasks.map((value) => ({
      ...value,
      task: restoreTask(value.task),
      ...(value.execution && ["queued", "running"].includes(value.task.state.status)
        ? { execution: { ...value.execution, phase: "interrupted" as const } }
        : {}),
    })),
  };
}
