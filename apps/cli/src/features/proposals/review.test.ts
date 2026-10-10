import { expect, it } from "vite-plus/test";
import {
  prepareReview,
  reviewInteraction,
  reviewedProposals,
  contentFromReviewText,
  ProfileReviewSchema,
} from "./review.ts";
import { answerQuestion } from "../interaction/plan.ts";
import { SourceSchema } from "../sources/contracts.ts";
import type { ProviderResult } from "../providers/result.ts";
import { ConfirmedFactSchema } from "../profile/contracts.ts";
const source = SourceSchema.parse({
  id: "source",
  revision: 1,
  kind: "source",
  origin: { kind: "user-statement" },
  text: "我熟悉 Vue，也了解 TypeScript",
});
const citation = {
  source: { id: source.id, revision: 1 },
  start: 0,
  end: source.text.length,
  quote: source.text,
};
const context = {
  facts: [],
  sources: [source],
  inputs: [{ kind: "source" as const, id: source.id, revision: 1 }],
  taskId: "task",
  attemptId: "attempt",
  target: "profile" as const,
};
const changes = () =>
  ["Vue", "TypeScript"].map((name) => ({
    id: name,
    target: "profile" as const,
    before: "",
    reason: "用户自述",
    support: "supported" as const,
    change: {
      type: "create" as const,
      targetId: `new-${name}`,
      after: { type: "skill" as const, name, selfAssessment: "熟悉" },
      sources: [citation],
    },
  }));
const result = (): Extract<ProviderResult, { kind: "profile-plan" }> => ({
  kind: "profile-plan",
  text: "请审阅",
  changes: changes(),
  questions: [],
});
it("only proposes supported, exact source changes and converts unsupported assertions into followups", () => {
  const review = prepareReview(result(), context);
  expect(review.proposals).toHaveLength(2);
  expect(review.proposals[0]?.state.status).toBe("pending");
  const unsupported = result();
  unsupported.changes[0]!.support = "unverified";
  unsupported.changes[1]!.change.sources = [];
  const followups = prepareReview(unsupported, context);
  expect(followups.proposals).toEqual([]);
  expect(followups.questions).toHaveLength(2);
  expect(context.facts).toEqual([]);
});
it("never turns a Docker self assessment into project deployment even when the model labels it supported", () => {
  const fact = ConfirmedFactSchema.parse({
    id: "docker",
    revision: 1,
    kind: "confirmed-fact",
    status: "active",
    content: { type: "skill", name: "Docker", selfAssessment: "了解" },
    sources: [citation],
  });
  const plan = result();
  plan.changes = [
    {
      ...plan.changes[0]!,
      change: {
        type: "create",
        targetId: "fabricated",
        after: { type: "project", name: "生产项目", contribution: "用 Docker 部署生产服务" },
        sources: [citation],
      },
    },
  ];
  const review = prepareReview(plan, {
    ...context,
    facts: [fact],
    inputs: [...context.inputs, { kind: "profile", id: fact.id, revision: 1 }],
  });
  expect(review.proposals).toEqual([]);
  expect(review.questions[0]).toContain("事实依据");
});
it("preserves unchanged choices and edits after discussion while changed items need review", () => {
  const review = prepareReview(result(), context);
  let state = reviewInteraction(review);
  state = answerQuestion(state, "Vue", { kind: "change", decision: "exclude", text: "尚无此资料" });
  state = answerQuestion(state, "TypeScript", {
    kind: "change",
    decision: "accept",
    text: "名称：TypeScript\n自评（不代表项目实践）：熟悉",
  });
  const next = result();
  next.changes[1]!.change.after = { type: "skill", name: "TypeScript", selfAssessment: "了解" };
  const revised = prepareReview(next, { ...context, attemptId: "second", previous: review });
  const panel = reviewInteraction(revised, state);
  expect(panel.progress.Vue?.answer).toEqual(state.progress.Vue?.answer);
  expect(panel.progress.TypeScript?.answer).toBeNull();
  expect(panel.progress.TypeScript?.changed).toBe(true);
  expect(() => reviewedProposals(revised, panel, context.inputs)).toThrow("待核对");
});
it("exclusion produces zero proposals, edits yield typed content and stale inputs block review", () => {
  const review = prepareReview(result(), context);
  let state = reviewInteraction(review);
  for (const item of review.changes)
    state = answerQuestion(state, item.id, {
      kind: "change",
      decision: "exclude",
      text: "尚无此资料",
    });
  expect(reviewedProposals(review, state, context.inputs)).toEqual([]);
  state = answerQuestion(state, "Vue", {
    kind: "change",
    decision: "edit",
    text: "名称：Vue\n自评（不代表项目实践）：仅了解",
  });
  expect(reviewedProposals(review, state, context.inputs)[0]?.change.after).toEqual({
    type: "skill",
    name: "Vue",
    selfAssessment: "仅了解",
  });
  expect(() =>
    reviewedProposals(review, state, [{ kind: "source", id: source.id, revision: 2 }]),
  ).toThrow("依据已变化");
  expect(() =>
    contentFromReviewText({ type: "skill", name: "Vue", selfAssessment: "了解" }, "没有字段名称"),
  ).toThrow("保留字段名称");
});
it("separates resume expression from personal facts and rejects misleading before values", () => {
  const resume = result();
  resume.changes.forEach((change) => {
    change.target = "resume";
  });
  const review = prepareReview(resume, { ...context, target: "resume" });
  expect(review.proposals).toEqual([]);
  expect(reviewInteraction(review).plan.target.kind).toBe("resume");
  expect(() => prepareReview(resume, context)).toThrow("修改目标");
  const bad = result();
  bad.changes[0]!.before = "伪造原文";
  expect(() => prepareReview(bad, context)).toThrow("修改前");
});
it("rejects duplicate persisted proposals and deduplicates multiple excerpts in resume inputs", () => {
  const review = prepareReview(result(), context);
  expect(() =>
    ProfileReviewSchema.parse({ ...review, proposals: [review.proposals[0], review.proposals[0]] }),
  ).toThrow("不一致");
  const resume = result();
  resume.changes.forEach((item) => {
    item.target = "resume";
    item.change.sources.push({ ...citation, start: 0, end: 1, quote: source.text.slice(0, 1) });
  });
  const panel = reviewInteraction(prepareReview(resume, { ...context, target: "resume" }));
  expect(panel.plan.questions[0]?.inputs).toEqual(context.inputs);
});
