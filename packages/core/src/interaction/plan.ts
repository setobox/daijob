import { z } from "zod";
import {
  IdSchema,
  RevisionSchema,
  TextSchema,
  InputSnapshotSchema,
  inputsAreCurrent,
  type InputSnapshot,
} from "../domain/revisions.ts";
import { editor, type Editor } from "./editor.ts";
import type { ProfileContent } from "../profile/contracts.ts";

const OptionSchema = z.strictObject({ id: IdSchema, label: TextSchema, description: z.string() });
const common = {
  id: IdSchema,
  title: TextSchema,
  description: z.string(),
  required: z.boolean(),
  inputs: InputSnapshotSchema,
};
const QuestionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("single"), options: z.array(OptionSchema).min(1) }),
  z.strictObject({ ...common, kind: z.literal("multiple"), options: z.array(OptionSchema).min(1) }),
  z.strictObject({ ...common, kind: z.literal("text") }),
  z.strictObject({
    ...common,
    kind: z.literal("change"),
    before: z.string(),
    after: TextSchema,
    reason: TextSchema,
    source: z.strictObject({ label: TextSchema, quote: TextSchema }),
  }),
]);
export const InteractionPlanSchema = z
  .strictObject({
    id: IdSchema,
    revision: RevisionSchema,
    target: z.strictObject({
      kind: z.enum(["profile", "resume", "job"]),
      label: TextSchema,
      scope: TextSchema,
    }),
    questions: z.array(QuestionSchema).min(1),
  })
  .superRefine((plan, context) => {
    const ids = new Set<string>();
    plan.questions.forEach((question, index) => {
      if (ids.has(question.id))
        context.addIssue({
          code: "custom",
          path: ["questions", index, "id"],
          message: "题目标识重复",
        });
      ids.add(question.id);
      if (
        "options" in question &&
        new Set(question.options.map((option) => option.id)).size !== question.options.length
      )
        context.addIssue({
          code: "custom",
          path: ["questions", index, "options"],
          message: "选项标识重复",
        });
    });
  });
export type InteractionPlan = z.infer<typeof InteractionPlanSchema>;
export type Question = InteractionPlan["questions"][number];
export type Answer =
  | { kind: "choice"; ids: string[]; supplement: string }
  | { kind: "text"; text: string }
  | {
      kind: "change";
      decision: "accept" | "edit" | "exclude";
      text: string;
      content?: ProfileContent | undefined;
    };
export type QuestionProgress = {
  answer: Answer | null;
  editor: Editor;
  editing: boolean;
  control: number;
  top: number;
  changed: boolean;
  sourceOpen: boolean;
  sourceTop: number;
  editorTop: number | null;
};
export type Interaction = {
  plan: InteractionPlan;
  progress: Record<string, QuestionProgress>;
  index: number;
  summaryRevision: number;
  status: "pending" | "completed" | "abandoned";
  removed: string[];
  error: string;
  summaryTop: number;
  summaryControl: number;
  abandoning: boolean;
};
const initialProgress = (question: Question): QuestionProgress => ({
  answer: null,
  editor: editor(question.kind === "change" ? question.after : ""),
  editing: question.kind === "text",
  control: question.kind === "text" ? -1 : 0,
  top: 0,
  changed: false,
  sourceOpen: false,
  sourceTop: 0,
  editorTop: null,
});
export function createInteraction(input: unknown): Interaction {
  const plan = InteractionPlanSchema.parse(input);
  return {
    plan,
    progress: Object.fromEntries(
      plan.questions.map((question) => [question.id, initialProgress(question)]),
    ),
    index: 0,
    summaryRevision: plan.revision,
    status: "pending",
    removed: [],
    error: "",
    summaryTop: 0,
    summaryControl: -1,
    abandoning: false,
  };
}
export function visitQuestion(state: Interaction, index: number): Interaction {
  const next = Math.max(0, Math.min(state.plan.questions.length, index));
  return {
    ...state,
    index: next,
    summaryRevision:
      next === state.plan.questions.length ? state.plan.revision : state.summaryRevision,
    error: "",
  };
}
export function updateProgress(
  state: Interaction,
  id: string,
  update: Partial<QuestionProgress>,
): Interaction {
  if (state.status !== "pending" || !state.progress[id]) return state;
  return {
    ...state,
    progress: { ...state.progress, [id]: { ...state.progress[id], ...update } },
    error: "",
  };
}
export function answerQuestion(state: Interaction, id: string, answer: Answer): Interaction {
  const question = state.plan.questions.find((question) => question.id === id);
  if (!question || !validAnswer(question, answer)) return { ...state, error: "请填写有效回答" };
  return updateProgress(state, id, { answer, editing: false, changed: false });
}
export function validAnswer(question: Question, answer: Answer | null): boolean {
  if (!answer) return !question.required;
  if (question.kind === "change")
    return (
      answer.kind === "change" &&
      (answer.content === undefined || answer.decision === "edit") &&
      (answer.decision === "exclude" ||
        (answer.decision === "accept"
          ? answer.text === question.after
          : Boolean(answer.text.trim())))
    );
  if (answer.kind === "text") return Boolean(answer.text.trim()) || !question.required;
  if (question.kind === "text" || answer.kind !== "choice") return false;
  return (
    new Set(answer.ids).size === answer.ids.length &&
    answer.ids.every((id) => question.options.some((option) => option.id === id)) &&
    (question.kind !== "single" || answer.ids.length === 1) &&
    (answer.ids.length > 0 || Boolean(answer.supplement.trim()) || !question.required)
  );
}
/** Compare actual content, options, scope and input revisions. Version alone never grants consent. */
export function reviseInteraction(state: Interaction, input: unknown): Interaction {
  const next = InteractionPlanSchema.parse(input);
  if (
    state.status !== "pending" ||
    next.id !== state.plan.id ||
    next.revision <= state.plan.revision
  )
    return state;
  const targetChanged = JSON.stringify(next.target) !== JSON.stringify(state.plan.target);
  const currentId = state.plan.questions[state.index]?.id;
  const progress = Object.fromEntries(
    next.questions.map((question) => {
      const previous = state.plan.questions.find((item) => item.id === question.id);
      const existing = state.progress[question.id];
      if (existing && !targetChanged && JSON.stringify(previous) === JSON.stringify(question))
        return [question.id, existing];
      return [
        question.id,
        {
          ...initialProgress(question),
          ...(existing ? { editor: existing.editor, editing: existing.editing } : {}),
          changed: true,
        },
      ];
    }),
  );
  const index = currentId
    ? Math.max(
        0,
        next.questions.findIndex((question) => question.id === currentId),
      )
    : next.questions.length;
  return {
    ...state,
    plan: next,
    progress,
    index,
    removed: state.plan.questions
      .filter((question) => !next.questions.some((item) => item.id === question.id))
      .map((question) => question.title),
    error: "计划已更新；变化项目需要重新核对",
  };
}
export function interactionSummary(state: Interaction) {
  const items = state.plan.questions.map((question) => {
    const progress = state.progress[question.id];
    const answer = progress?.answer ?? null;
    const pending =
      !validAnswer(question, answer) || Boolean(progress?.changed) || Boolean(progress?.editing);
    const importDecision = state.progress[`import-decision/${question.id}`]?.answer;
    const excluded =
      answer?.kind === "change" &&
      (answer.decision === "exclude" ||
        (importDecision?.kind === "choice" && importDecision.ids[0] === "ignore"));
    const text =
      answer?.kind === "text"
        ? answer.text
        : answer?.kind === "change"
          ? excluded && question.kind === "change"
            ? question.before
            : answer.text
          : answer?.kind === "choice" && "options" in question
            ? [
                ...answer.ids.map(
                  (id) => question.options.find((option) => option.id === id)?.label ?? id,
                ),
                answer.supplement,
              ]
                .filter(Boolean)
                .join("；")
            : "未回答";
    return {
      id: question.id,
      title: question.title,
      pending,
      excluded,
      text,
      change: question.kind === "change",
    };
  });
  return {
    items,
    pending: items.filter((item) => item.pending).length,
    retained: items.filter((item) => item.change && !item.excluded && !item.pending).length,
    excluded: items.filter((item) => item.excluded).length,
  };
}
/** Only completes the panel; ProfileStore submits personal facts in the same transaction. */
export function confirmInteraction(
  state: Interaction,
  expectedRevision: number,
  currentInputs: InputSnapshot,
): Interaction {
  if (state.status !== "pending") return state;
  if (expectedRevision !== state.plan.revision)
    return { ...state, error: "计划版本已变化，请返回核对" };
  const expired = state.plan.questions.find(
    (question) => !inputsAreCurrent(question.inputs, currentInputs),
  );
  if (expired) return { ...state, error: `${expired.title}的依据已过期；整份计划未确认` };
  if (interactionSummary(state).pending) return { ...state, error: "仍有待回答或待核对项目" };
  return { ...state, status: "completed", error: "" };
}
export function abandonInteraction(state: Interaction): Interaction {
  return state.status === "pending"
    ? { ...state, status: "abandoned", error: "", abandoning: false }
    : state;
}
export function demoPlan(): InteractionPlan {
  return InteractionPlanSchema.parse({
    id: "local-panel-demo",
    revision: 1,
    target: {
      kind: "profile",
      label: "个人资料（本地测试样例）",
      scope: "只验证面板选择，不写入资料或简历",
    },
    questions: [
      {
        id: "purpose",
        kind: "single",
        title: "这次希望重点调整什么？",
        description: "单选；仅记录本轮方向。",
        required: true,
        inputs: [],
        options: [
          { id: "projects", label: "项目选择与排序", description: "突出与目标相关的既有经历" },
          { id: "wording", label: "技能与项目表述", description: "精简措辞，保持事实不变" },
          { id: "both", label: "两者都调整", description: "同时检查选材和表述" },
        ],
      },
      {
        id: "scope",
        kind: "multiple",
        title: "需要检查哪些部分？",
        description: "多选；补充说明单独保存。",
        required: true,
        inputs: [],
        options: [
          { id: "project", label: "项目贡献", description: "区分本人职责和团队成果" },
          { id: "skill", label: "技能自评", description: "不会当成已发生的项目实践" },
        ],
      },
      {
        id: "context",
        kind: "text",
        title: "补充本轮要求",
        description: "自填；不知道的事实无需补造。",
        required: true,
        inputs: [],
      },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `change-${i + 1}`,
        kind: "change",
        title: `修改 ${i + 1}：精简项目表述`,
        description: "本地测试建议，不代表真实模型输出。",
        required: true,
        inputs: [],
        before: `负责示例项目 ${i + 1} 中的职位管理功能开发`,
        after: `开发示例项目 ${i + 1} 的职位管理功能`,
        reason: "减少重复措辞，不新增事实",
        source: {
          label: `测试资料 ${i + 1} · 用户自述样例`,
          quote: `负责示例项目 ${i + 1} 中的职位管理功能开发`,
        },
      })),
    ],
  });
}
