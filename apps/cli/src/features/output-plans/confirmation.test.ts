import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import { finalResumeText } from "./confirmation.ts";
import type { Resume } from "./resume.ts";
let path: string, store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), "daijob-confirm-resume-"));
  store = new ProfileStore(path);
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
function fixture() {
  const fact = store.saveManual({ type: "project", name: "工具", contribution: "本人编写 CLI" });
  let resume = store.createResume("通用简历");
  resume = store.editResume(resume.id, resume.revision, {
    kind: "add",
    fact,
    part: "contribution",
  });
  return { fact, resume };
}
function choose(resume: Resume, text = finalResumeText(resume)) {
  let panel = answerQuestion(resume.confirmation!.panel, "final-body", {
    kind: "change",
    decision: text === finalResumeText(resume) ? "accept" : "edit",
    text,
  });
  panel = visitQuestion(panel, panel.plan.questions.length);
  return store.saveResumeConfirmation(resume.id, resume.revision, panel);
}
it("confirms all final content once, persists receipt and preserves facts", () => {
  const f = fixture();
  let r = choose(store.prepareResumeConfirmation(f.resume.id, f.resume.revision));
  expect(r.plan.state.status).toBe("draft");
  const before = r;
  r = store.confirmResume(r.id, r.revision, r.confirmation!.id);
  expect(r.plan.state.status).toBe("confirmed");
  expect(r.confirmation?.confirmedRevision).toBe(r.plan.revision);
  expect(store.prepareResumeConfirmation(r.id, r.revision)).toEqual(r);
  expect(store.confirmResume(before.id, before.revision, before.confirmation!.id)).toEqual(r);
  expect(store.getFact(f.fact.id)).toEqual(f.fact);
  store.close();
  store = new ProfileStore(path);
  expect(store.getResume(r.id)).toEqual(r);
});
it("requires summary and exact complete final expressions, with no empty confirmation", () => {
  const empty = store.createResume("空");
  expect(() => store.prepareResumeConfirmation(empty.id, empty.revision)).toThrow("空方案");
  const f = fixture();
  let r = store.prepareResumeConfirmation(f.resume.id, f.resume.revision);
  expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow("汇总");
  r = choose(r, "未经编排的改写");
  expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow("全部最终正文");
  expect(store.getResume(r.id)?.plan.state.status).toBe("draft");
});
it("invalidates confirmation after expression edits, then explicitly reconfirms a new revision", () => {
  const f = fixture();
  let r = choose(store.prepareResumeConfirmation(f.resume.id, f.resume.revision));
  r = store.confirmResume(r.id, r.revision, r.confirmation!.id);
  r = store.editResume(r.id, r.revision, {
    kind: "text",
    entryId: r.plan.entries[0]!.id,
    text: "CLI 实现",
  });
  expect(r.plan.state.status).toBe("draft");
  expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow("变更");
  r = choose(store.prepareResumeConfirmation(r.id, r.revision));
  expect(store.confirmResume(r.id, r.revision, r.confirmation!.id).plan.state.status).toBe(
    "confirmed",
  );
});
it.each(["profile", "source", "job"] as const)(
  "invalidates on related %s changes and refuses stale final consent",
  (kind) => {
    const f = fixture();
    const job = store.createJob("岗位");
    let r =
      kind === "job" ? store.createResume("岗位简历", { kind: "job", jobId: job.id }) : f.resume;
    if (kind === "job")
      r = store.editResume(r.id, r.revision, { kind: "add", fact: f.fact, part: "contribution" });
    r = choose(store.prepareResumeConfirmation(r.id, r.revision));
    if (kind === "profile") store.saveManual({ ...f.fact.content, name: "新版工具" }, f.fact);
    if (kind === "source") {
      const s = store.getSource(f.fact.sources[0]!.source.id)!;
      store.saveSource({ ...s, revision: s.revision + 1, text: "修订原文" });
    }
    if (kind === "job") store.saveJob(job.id, job.revision, { name: "新岗位", jd: null });
    expect(store.getResume(r.id)?.plan.state.status).toBe("expired");
    expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow("变更");
    if (kind === "source")
      expect(() => store.recheckResume(r.id, r.revision)).toThrow("来源已变更");
    else {
      r = store.recheckResume(r.id, r.revision);
      expect(r.plan.state.status).toBe("draft");
      expect(r.confirmation).toBeNull();
    }
  },
);
it("blocks confirmation races and rolls back both plan and receipt on failure", () => {
  const f = fixture();
  let r = choose(store.prepareResumeConfirmation(f.resume.id, f.resume.revision));
  const second = new ProfileStore(path);
  try {
    second.editResume(r.id, r.revision, { kind: "lock", entryId: r.plan.entries[0]!.id });
    expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow("简历已变更");
  } finally {
    second.close();
  }
  r = store.getResume(r.id)!;
  r = choose(store.prepareResumeConfirmation(r.id, r.revision));
  const db = new DatabaseSync(store.filename);
  db.exec(
    "CREATE TRIGGER fail_resume BEFORE UPDATE ON resumes BEGIN SELECT RAISE(ABORT, 'receipt failure'); END",
  );
  expect(() => store.confirmResume(r.id, r.revision, r.confirmation!.id)).toThrow(
    "receipt failure",
  );
  expect(store.getResume(r.id)).toEqual(r);
  db.close();
});
it("rejects corrupt resume dependencies and leaves migration bytes intact", () => {
  const f = fixture();
  store.close();
  const db = new DatabaseSync(join(path, "profile.sqlite3"));
  const payload = JSON.parse(
    String(db.prepare("SELECT payload FROM resumes").get()?.payload),
  ) as Resume;
  payload.plan.inputs = payload.plan.inputs.filter((r) => r.kind !== "source");
  db.prepare("UPDATE resumes SET payload = ?").run(JSON.stringify(payload));
  db.exec("PRAGMA user_version = 12");
  db.close();
  const bytes = readFileSync(join(path, "profile.sqlite3"));
  expect(() => new ProfileStore(path)).toThrow("初始化失败");
  expect(readFileSync(join(path, "profile.sqlite3"))).toEqual(bytes);
  const repair = new DatabaseSync(join(path, "profile.sqlite3"));
  repair.prepare("UPDATE resumes SET payload=?").run(JSON.stringify(f.resume));
  repair.close();
  store = new ProfileStore(path);
});
