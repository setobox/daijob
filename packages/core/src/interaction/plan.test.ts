import { reviewPlan } from "../testing/review-plan.ts";
import { describe, expect, it } from "vite-plus/test";
import {
  createInteraction,
  answerQuestion,
  updateProgress,
  visitQuestion,
  reviseInteraction,
  interactionSummary,
  confirmInteraction,
  abandonInteraction,
  InteractionPlanSchema,
  type Interaction,
} from "./plan.ts";
import { editor } from "./editor.ts";
function answered(): Interaction {
  let state = createInteraction(reviewPlan());
  state = answerQuestion(state, "purpose", { kind: "choice", ids: ["projects"], supplement: "" });
  state = answerQuestion(state, "scope", {
    kind: "choice",
    ids: ["project", "skill"],
    supplement: "保持真实",
  });
  state = answerQuestion(state, "context", { kind: "text", text: "突出本人贡献" });
  for (const question of state.plan.questions)
    if (question.kind === "change")
      state = answerQuestion(state, question.id, {
        kind: "change",
        decision: "accept",
        text: question.after,
      });
  return visitQuestion(state, state.plan.questions.length);
}
describe("interaction plan progress", () => {
  it("validates duplicate identities and unknown plan fields at the boundary", () => {
    const plan = reviewPlan();
    expect(
      InteractionPlanSchema.safeParse({
        ...plan,
        questions: [plan.questions[0], plan.questions[0]],
      }).success,
    ).toBe(false);
    expect(() => createInteraction({ ...plan, unexpected: true })).toThrow();
  });
  it("supports 8 changes with 5 retained, 3 excluded and one edited final value", () => {
    let state = answered();
    for (let i = 6; i <= 8; i++)
      state = answerQuestion(state, `change-${i}`, {
        kind: "change",
        decision: "exclude",
        text: "",
      });
    state = answerQuestion(state, "change-2", {
      kind: "change",
      decision: "edit",
      text: "经本人编辑的最终内容",
    });
    expect(interactionSummary(state)).toMatchObject({ retained: 5, excluded: 3, pending: 0 });
    expect(interactionSummary(state).items.find((item) => item.id === "change-2")?.text).toBe(
      "经本人编辑的最终内容",
    );
    expect(state.status).toBe("pending");
  });
  it("preserves unchanged answers and in-progress edits; resets changed or added questions", () => {
    let state = answered();
    state = updateProgress(state, "change-2", {
      editing: true,
      editor: editor("编辑一半"),
      top: 3,
    });
    state = visitQuestion(state, 4);
    const next = {
      ...state.plan,
      revision: 2,
      questions: state.plan.questions.map((question) =>
        question.id === "change-3" && question.kind === "change"
          ? { ...question, after: "新版" }
          : question,
      ),
    };
    const revised = reviseInteraction(state, next);
    expect(revised.progress["change-2"]).toEqual(state.progress["change-2"]);
    expect(revised.progress["change-3"]).toMatchObject({ answer: null, changed: true });
    expect(revised.index).toBe(4);
    expect(reviseInteraction(revised, state.plan)).toBe(revised);
  });
  it("lists removed questions and invalidates all prior consent when target scope changes", () => {
    const state = answered();
    const next = reviseInteraction(state, {
      ...state.plan,
      revision: 2,
      target: { ...state.plan.target, scope: "新版范围" },
      questions: state.plan.questions.slice(1),
    });
    expect(next.removed).toContain("这次希望重点调整什么？");
    expect(Object.values(next.progress).every((item) => item.answer === null && item.changed)).toBe(
      true,
    );
  });
  it("does not let stale summary versions, unfinished edits, or changed dependencies confirm", () => {
    const state = answered();
    expect(confirmInteraction(state, 0, []).error).toContain("版本");
    expect(
      confirmInteraction(updateProgress(state, "change-1", { editing: true }), 1, []).status,
    ).toBe("pending");
    const withInput = {
      ...state,
      plan: {
        ...state.plan,
        questions: state.plan.questions.map((question) => ({
          ...question,
          inputs: [{ kind: "profile" as const, id: "profile-1", revision: 1 }],
        })),
      },
    };
    const failed = confirmInteraction(withInput, 1, [
      { kind: "profile", id: "profile-1", revision: 2 },
    ]);
    expect(failed.error).toContain("过期");
    expect(failed.progress).toEqual(state.progress);
    expect(
      confirmInteraction(withInput, 1, [{ kind: "profile", id: "profile-1", revision: 1 }]).status,
    ).toBe("completed");
  });
  it("allows all-excluded zero changes, confirms once, and makes abandonment distinct from return", () => {
    let state = answered();
    for (const question of state.plan.questions)
      if (question.kind === "change")
        state = answerQuestion(state, question.id, {
          kind: "change",
          decision: "exclude",
          text: question.before,
        });
    expect(interactionSummary(state)).toMatchObject({ retained: 0, excluded: 8, pending: 0 });
    const done = confirmInteraction(state, 1, []);
    expect(done.status).toBe("completed");
    expect(confirmInteraction(done, 1, [])).toBe(done);
    expect(visitQuestion(state, 2).status).toBe("pending");
    const abandoned = abandonInteraction(state);
    expect(abandoned.status).toBe("abandoned");
    expect(abandoned.progress).toEqual(state.progress);
    expect(confirmInteraction(abandoned, 1, [])).toBe(abandoned);
  });
  it("rejects invalid option identities and blank required self-written answers", () => {
    const state = createInteraction(reviewPlan());
    expect(
      answerQuestion(state, "purpose", { kind: "choice", ids: ["unknown"], supplement: "" }).error,
    ).toBeTruthy();
    expect(answerQuestion(state, "context", { kind: "text", text: "  " }).error).toBeTruthy();
    expect(confirmInteraction(state, 1, []).error).toContain("待回答");
    expect(
      answerQuestion(state, "change-1", {
        kind: "change",
        decision: "accept",
        text: "未经核对的替换",
      }).error,
    ).toBeTruthy();
  });
});
