import type { ProfileStore } from "../profile/store.ts";
import { prepareRequirements, requirementsInteraction } from "../jobs/requirements.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import { suggestionBefore, suggestionsInteraction, type Suggestion } from "../jobs/suggestions.ts";
import type { ConfirmedFact, ProfileContent } from "../profile/contracts.ts";
import { renderMarkdown } from "./markdown.ts";
import type { Resume } from "./resume.ts";
export function confirmFixture(store: ProfileStore, resume: Resume): Resume {
  let r = store.prepareResumeConfirmation(resume.id, resume.revision);
  let panel = answerQuestion(r.confirmation!.panel, "final-body", {
    kind: "change",
    decision: "accept",
    text: renderMarkdown(r),
  });
  panel = visitQuestion(panel, panel.plan.questions.length);
  r = store.saveResumeConfirmation(r.id, r.revision, panel);
  return store.confirmResume(r.id, r.revision, r.confirmation!.id);
}
export function applicationFixture(
  store: ProfileStore,
  kinds: Suggestion["kind"][] = ["expression"],
  alternate?: ProfileContent,
) {
  const initial = store.createJob("建议岗位", {
    text: "Vue",
    material: [{ kind: "text", text: "Vue", importMethod: "typed" }],
    transcriptions: [],
  });
  const docs = store.requirementDocuments(initial);
  const requirements = prepareRequirements(
    initial,
    docs,
    [
      {
        id: "vue",
        text: "Vue",
        category: "required",
        basis: "explicit",
        reason: "原文",
        citations: [{ document: docs[0]!.ref, start: 0, end: 3, quote: "Vue" }],
      },
    ],
    [],
  );
  let panel = requirementsInteraction(requirements);
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, { kind: "change", decision: "accept", text: q.after });
  panel = visitQuestion(panel, panel.plan.questions.length);
  store.submitRequirementsReview(
    store.saveSession({
      ...store.openJobSession(initial.id),
      requirementsReview: requirements,
      interaction: panel,
    }),
    requirements.revision,
  );
  const job = store.getJob(initial.id)!;
  const a = store.saveManual({ type: "project", name: "甲", contribution: "使用 Vue 开发页面" });
  const b = store.saveManual(
    alternate ?? { type: "project", name: "乙", contribution: "使用 Vue 实现工具" },
  );
  const skill = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解 Vue 基础" });
  const item = (kind: Suggestion["kind"], index: number): Suggestion => {
    const facts: ConfirmedFact[] =
      kind === "order" ? [b, a] : kind === "replace" ? [a, b] : kind === "skill" ? [skill] : [a];
    return {
      id: `s${index}`,
      kind,
      requirements: ["vue"],
      facts: facts.map(({ id, revision }) => ({ id, revision })),
      sources: facts.flatMap((f) => f.sources),
      before: suggestionBefore(facts),
      after:
        kind === "order"
          ? "将乙放在甲前面"
          : kind === "replace"
            ? "建议以乙替换甲"
            : kind === "skill"
              ? "自评：了解 Vue 基础"
              : "使用 Vue 完成页面开发",
      claim: kind === "skill" ? "self-assessment" : kind === "expression" ? "practice" : "record",
      reason: "突出相关依据",
      support: "supported",
    };
  };
  const review = store.prepareJobSuggestions(
    { id: job.id, revision: job.revision },
    { kind: "job-suggestions", text: "建议", items: kinds.map(item), questions: [] },
    [a, b, skill],
  );
  panel = suggestionsInteraction(review);
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, { kind: "change", decision: "accept", text: q.after });
  panel = visitQuestion(panel, panel.plan.questions.length);
  store.submitSuggestions(
    store.saveSession({
      ...store.openJobSession(job.id),
      suggestionReview: review,
      interaction: panel,
    }),
    review.revision,
    "prepare",
  );
  let resume = store.createResume("岗位简历", { kind: "job", jobId: job.id });
  resume = store.editResume(resume.id, resume.revision, {
    kind: "add",
    fact: a,
    part: "contribution",
  });
  if (kinds.includes("order"))
    resume = store.editResume(resume.id, resume.revision, {
      kind: "add",
      fact: b,
      part: "contribution",
    });
  return { job, a, b, skill, resume };
}
