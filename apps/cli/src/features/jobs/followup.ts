import { randomUUID } from "node:crypto";
import {
  createInteraction,
  answerQuestion,
  updateProgress,
  type Interaction,
} from "../interaction/plan.ts";
import {
  prepareSuggestions,
  suggestionBefore,
  suggestionsInteraction,
  type SuggestionReview,
} from "./suggestions.ts";
import { prepareReview, type ProfileReview } from "../proposals/review.ts";
import type { ProviderResult } from "../providers/result.ts";
import type { Source } from "../sources/contracts.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";
import type { InputSnapshot } from "../../domain/revisions.ts";

export function followupInteraction(review: SuggestionReview, suspended: Interaction): Interaction {
  if (
    review.submission ||
    suspended.status !== "pending" ||
    suspended.plan.id !== review.id ||
    suspended.plan.revision !== review.revision ||
    !review.questions.length
  )
    throw new Error("当前没有可补充的待审阅证据缺口");
  let panel = createInteraction({
    id: `job-followup/${randomUUID()}`,
    revision: 1,
    target: {
      kind: "profile",
      label: "岗位证据缺口的补充回答",
      scope:
        "回答先整理为个人事实候选；本人核对后明确确认并更新个人资料，再返回原岗位建议。可留空或跳过。",
    },
    questions: review.questions.map((q) => ({
      id: `followup/${q.id}`,
      kind: "text",
      title: q.text,
      description: `关联要求：${q.requirements.map((id) => review.requirements.find((r) => r.id === id)!.text).join("；")}。请区分本人职责、团队成果和技能自评；未发生或不清楚可留空。`,
      required: false,
      inputs: review.inputs,
    })),
  });
  for (const q of panel.plan.questions) {
    const old = suspended.progress[q.id];
    if (old?.answer?.kind === "text") panel = answerQuestion(panel, q.id, old.answer);
    panel = updateProgress(panel, q.id, {
      ...(old ? { editor: old.editor } : {}),
      editing: false,
      control: 0,
    });
  }
  return panel;
}
export function followupAnswers(panel: Interaction): { id: string; text: string }[] {
  if (
    panel.plan.questions.some((q) => panel.progress[q.id]?.editing || panel.progress[q.id]?.changed)
  )
    throw new Error("请先记录正在编辑或变化的回答，再整理事实");
  return panel.plan.questions.flatMap((q) => {
    const answer = panel.progress[q.id]?.answer;
    return answer?.kind === "text" && answer.text.trim() ? [{ id: q.id, text: answer.text }] : [];
  });
}
export function prepareFollowupReview(
  input: ProviderResult,
  context: Parameters<typeof prepareReview>[1],
  answers: Source[],
): ProfileReview {
  if (input.kind !== "profile-plan" || context.target !== "profile")
    throw new Error("补充事实必须更新个人资料目标");
  if (input.changes.some((item) => item.target !== "profile"))
    throw new Error("补充事实候选不能修改简历目标");
  // Only a user's new statements can support a new personal fact; JD and existing self-assessment cannot.
  const questions = [...input.questions];
  const changes = input.changes.filter((item) => {
    const userCitations = item.change.sources.filter((c) =>
      answers.some((s) => s.id === c.source.id && s.revision === c.source.revision),
    );
    const practice = ["project", "employment"].includes(item.change.after.type);
    const evidence = userCitations.map((c) => c.quote).join("\n");
    const limited =
      /(?:没有|未曾|尚未|没做过|不能|不会|希望|打算|计划).{0,24}(?:负责|部署|开发|实现|搭建|维护|参与|完成)|(?:负责|部署|开发|实现|搭建|维护|参与|完成).{0,12}(?:仅为计划|尚未发生)/u.test(
        evidence,
      );
    if (
      !userCitations.length ||
      (practice &&
        (limited ||
          !/(?:我|本人).{0,32}(?:负责|部署|开发|实现|搭建|维护|参与|完成)|(?:本人贡献|职责)[：:]/u.test(
            evidence,
          )))
    ) {
      questions.push(
        `请核对补充事实「${item.id}」：需要本人新提供的事实依据；技能自评或团队描述不能代替个人实践。`,
      );
      return false;
    }
    return true;
  });
  return prepareReview({ ...input, changes, questions }, context);
}
/** Revalidates prior candidates immediately; new candidates still require a new suggestion review. */
export function refreshSuggestions(
  review: SuggestionReview,
  suspended: Interaction,
  facts: ConfirmedFact[],
  inputs: InputSnapshot,
): { review: SuggestionReview; interaction: Interaction } {
  const items = review.items.map((item) => {
    const selected = item.facts.flatMap((ref) =>
      facts.filter((fact) => fact.id === ref.id && fact.status === "active"),
    );
    if (
      selected.length === item.facts.length &&
      selected.every((fact, index) => fact.revision === item.facts[index]!.revision)
    )
      return item;
    return {
      ...item,
      facts: selected.map(({ id, revision }) => ({ id, revision })),
      before: suggestionBefore(selected),
      sources: selected.flatMap((fact) => fact.sources),
    };
  });
  const next = prepareSuggestions(
    {
      kind: "job-suggestions",
      text: "补充事实后重新核对建议依据",
      items,
      questions: review.questions,
    },
    { job: review.job, requirements: review.requirements, facts, inputs },
    review,
  );
  return { review: next, interaction: suggestionsInteraction(next, suspended) };
}
