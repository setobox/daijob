import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { answerQuestion, visitQuestion, abandonInteraction } from "../interaction/plan.ts";
import { applicationFixture } from "../testing/output-plans.ts";
import type { Suggestion } from "../jobs/suggestions.ts";
import type { Resume } from "./resume.ts";
let path: string, store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), "daijob-apply-"));
  store = new ProfileStore(path);
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
function choose(resume: Resume, exclude: string[] = []) {
  let panel = resume.application!.panel;
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, {
        kind: "change",
        decision: exclude.includes(q.id) ? "exclude" : "accept",
        text: q.after,
      });
  panel = visitQuestion(panel, panel.plan.questions.length);
  return store.saveResumeApplication(resume.id, resume.revision, panel);
}
it.each(["order", "replace", "skill", "expression"] as Suggestion["kind"][])(
  "previews and applies %s only to the target resume, then undoes it",
  (kind) => {
    const f = applicationFixture(store, [kind]);
    const original = f.resume;
    let r = store.prepareResumeApplication(original.id, original.revision);
    expect(store.getFact(f.a.id)).toEqual(f.a);
    expect(r.plan).toEqual(original.plan);
    r = choose(r);
    r = store.applyResumeApplication(r.id, r.revision, r.application!.id);
    if (kind === "order") expect(r.plan.entries[0]?.facts[0]?.id).toBe(f.b.id);
    if (kind === "replace") {
      expect(r.materials[0]?.fact.id).toBe(f.b.id);
      expect(r.plan.entries[0]?.text).toBe("使用 Vue 实现工具");
    }
    if (kind === "skill") expect(r.plan.entries.at(-1)?.text).toBe("自评：了解 Vue 基础");
    if (kind === "expression") expect(r.plan.entries[0]?.text).toBe("使用 Vue 完成页面开发");
    expect(store.applyResumeApplication(r.id, r.revision - 1, r.application!.id)).toEqual(r);
    r = store.undoResumeApplication(r.id, r.revision);
    expect(r.plan.entries).toEqual(original.plan.entries);
    expect(r.materials).toEqual(original.materials);
    expect(store.getFact(f.a.id)).toEqual(f.a);
    expect(store.getFact(f.b.id)).toEqual(f.b);
  },
);
it("rejects conflicting removal and promotion, but permits excluding an operation", () => {
  const f = applicationFixture(store, ["order", "replace"]);
  let r = choose(store.prepareResumeApplication(f.resume.id, f.resume.revision));
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow(
    /冲突|替代事实/,
  );
  expect(store.getResume(r.id)?.plan.entries).toEqual(f.resume.plan.entries);
  r = choose(r, ["s1"]);
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).not.toThrow();
});
it("lets users explicitly select a granular replacement and preserves its attribution", () => {
  const f = applicationFixture(store, ["replace"], {
    type: "project",
    formatVersion: 2,
    name: "乙",
    descriptions: [
      { id: "personal", text: "本人使用 Vue 实现页面", attribution: "personal" },
      { id: "team", text: "团队使用 Vue 上线工具", attribution: "team" },
    ],
  });
  let r = store.prepareResumeApplication(f.resume.id, f.resume.revision);
  let panel = answerQuestion(r.application!.panel, "part/s0", {
    kind: "choice",
    ids: ["descriptions/team"],
    supplement: "",
  });
  r = store.saveResumeApplication(r.id, r.revision, panel);
  r = choose(r);
  r = store.applyResumeApplication(r.id, r.revision, r.application!.id);
  expect(r.materials[0]?.part).toBe("descriptions/team");
  expect(r.plan.entries[0]?.text).toBe("团队使用 Vue 上线工具");
});
it("rejects removing and rewriting the same entry in one batch", () => {
  const f = applicationFixture(store, ["expression", "replace"]);
  const r = choose(store.prepareResumeApplication(f.resume.id, f.resume.revision));
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow(
    "操作冲突",
  );
  expect(store.getResume(r.id)?.plan.entries).toEqual(f.resume.plan.entries);
});
it("rechecks locks, stale inputs, summary and later edits before applying", () => {
  const f = applicationFixture(store);
  let r = store.editResume(f.resume.id, f.resume.revision, {
    kind: "lock",
    entryId: f.resume.plan.entries[0]!.id,
  });
  r = store.prepareResumeApplication(r.id, r.revision);
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow("汇总");
  r = choose(r);
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow("锁定");
  r = store.editResume(r.id, r.revision, { kind: "lock", entryId: r.plan.entries[0]!.id });
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow("变化");
});
it("persists edited choices and allows rejecting every suggestion without changing the plan", () => {
  const f = applicationFixture(store);
  let r = choose(store.prepareResumeApplication(f.resume.id, f.resume.revision), ["s0"]);
  store.close();
  store = new ProfileStore(path);
  expect(store.getResume(r.id)).toEqual(r);
  r = store.applyResumeApplication(r.id, r.revision, r.application!.id);
  expect(r.plan).toEqual(f.resume.plan);
  expect(r.undo).toBeNull();
});
it("preserves progress on transaction failure and rejects undo over later edits", () => {
  const f = applicationFixture(store);
  let r = choose(store.prepareResumeApplication(f.resume.id, f.resume.revision));
  const db = new DatabaseSync(store.filename);
  db.exec(
    "CREATE TRIGGER fail_resume BEFORE UPDATE ON resumes BEGIN SELECT RAISE(ABORT, 'disk failure'); END",
  );
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow(
    "disk failure",
  );
  expect(store.getResume(r.id)).toEqual(r);
  db.exec("DROP TRIGGER fail_resume");
  db.close();
  r = store.applyResumeApplication(r.id, r.revision, r.application!.id);
  r = store.editResume(r.id, r.revision, {
    kind: "text",
    entryId: r.plan.entries[0]!.id,
    text: "后来修改",
  });
  expect(() => store.undoResumeApplication(r.id, r.revision)).toThrow("后续修改");
});
it("abandoning an expired application changes no facts or expressions", () => {
  const f = applicationFixture(store);
  let r = store.prepareResumeApplication(f.resume.id, f.resume.revision);
  store.saveManual({ ...f.a.content, name: "已变更" }, f.a);
  r = choose(r);
  expect(() => store.applyResumeApplication(r.id, r.revision, r.application!.id)).toThrow("变化");
  const saved = store.saveResumeApplication(
    r.id,
    r.revision,
    abandonInteraction(r.application!.panel),
  );
  expect(saved.plan.entries).toEqual(f.resume.plan.entries);
  expect(saved.application?.panel.status).toBe("abandoned");
});
