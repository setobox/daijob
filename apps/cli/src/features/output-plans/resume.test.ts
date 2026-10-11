import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { materialOptions, materialHeading, attribution, ResumeSchema } from "./resume.ts";
let path: string;
let store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), "daijob-resume-"));
  store = new ProfileStore(path);
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
export const project = {
  type: "project",
  formatVersion: 2,
  name: "中文工具👩‍💻",
  role: "开发",
  period: { start: "2023-01", end: "2024-02" },
  descriptions: [
    { id: "one", text: "本人实现 Vue 页面", attribution: "personal" },
    { id: "two", text: "团队上线服务", attribution: "team" },
  ],
} as const;
it("selects individual facts, preserves periods and attribution, and reopens without a Provider", () => {
  const fact = store.saveManual(project);
  expect(materialOptions(fact).map((m) => m.part)).toEqual([
    "descriptions/one",
    "descriptions/two",
  ]);
  let r = store.createResume("通用简历");
  r = store.editResume(r.id, r.revision, { kind: "add", fact, part: "descriptions/two" });
  expect(materialHeading(r.materials[0]!)).toContain("2023-01 — 2024-02");
  expect(attribution(r.materials[0]!)).toBe("团队成果");
  store.close();
  store = new ProfileStore(path);
  expect(store.getResume(r.id)).toEqual(r);
  expect(store.listFacts()).toEqual([fact]);
});
it("edits, orders and locks expressions without changing facts", () => {
  const fact = store.saveManual(project);
  let r = store.createResume("编排");
  for (const option of materialOptions(fact))
    r = store.editResume(r.id, r.revision, { kind: "add", fact, part: option.part });
  const a = r.plan.entries[0]!.id,
    b = r.plan.entries[1]!.id;
  r = store.editResume(r.id, r.revision, { kind: "move", entryId: b, direction: -1 });
  expect(r.plan.entries.map((e) => e.id)).toEqual([b, a]);
  r = store.editResume(r.id, r.revision, { kind: "text", entryId: a, text: "完成 Vue 页面" });
  r = store.editResume(r.id, r.revision, { kind: "lock", entryId: a });
  for (const kind of ["remove", "text"] as const)
    expect(() => store.editResume(r.id, r.revision, { kind, entryId: a, text: "改写" })).toThrow(
      "锁定",
    );
  expect(() =>
    store.editResume(r.id, r.revision, { kind: "move", entryId: b, direction: 1 }),
  ).toThrow("锁定");
  expect(store.getFact(fact.id)).toEqual(fact);
});
it("rejects stale or duplicate selection and concurrent edits", () => {
  const fact = store.saveManual(project);
  let r = store.createResume("并发");
  r = store.editResume(r.id, r.revision, { kind: "add", fact, part: "descriptions/one" });
  expect(() =>
    store.editResume(r.id, r.revision, { kind: "add", fact, part: "descriptions/one" }),
  ).toThrow("已选入");
  const second = new ProfileStore(path);
  try {
    second.editResume(r.id, r.revision, { kind: "lock", entryId: r.plan.entries[0]!.id });
    expect(() =>
      store.editResume(r.id, r.revision, { kind: "remove", entryId: r.plan.entries[0]!.id }),
    ).toThrow("简历已变更");
  } finally {
    second.close();
  }
  store.saveManual({ ...project, name: "新名称" }, fact);
  expect(() =>
    store.editResume(r.id, r.revision + 1, { kind: "add", fact, part: "descriptions/two" }),
  ).toThrow("资料已变更");
  expect(store.getResume(r.id)?.plan.state.status).toBe("expired");
});
it("keeps general and job resumes separate and invalidates on JD changes", () => {
  const job = store.createJob("岗位");
  const general = store.createResume("通用");
  const r = store.createResume("岗位简历", { kind: "job", jobId: job.id });
  store.saveJob(job.id, job.revision, { name: "新岗位", jd: null });
  expect(store.getResume(r.id)?.plan.state.status).toBe("expired");
  expect(store.getResume(general.id)?.plan.state.status).toBe("draft");
});
it("rejects forged snapshots and rolls back failed writes", () => {
  const fact = store.saveManual(project);
  const r = store.createResume("回滚");
  const db = new DatabaseSync(store.filename);
  db.exec(
    "CREATE TRIGGER fail_resume BEFORE UPDATE ON resumes BEGIN SELECT RAISE(ABORT, 'write failure'); END",
  );
  expect(() =>
    store.editResume(r.id, r.revision, { kind: "add", fact, part: "descriptions/one" }),
  ).toThrow("write failure");
  expect(store.getResume(r.id)).toEqual(r);
  db.close();
  expect(
    ResumeSchema.safeParse({ ...r, materials: [{ entryId: "missing", fact, part: "bad" }] })
      .success,
  ).toBe(false);
});
it("migrates v12 atomically and preserves existing facts", () => {
  const fact = store.saveManual(project);
  store.close();
  const db = new DatabaseSync(join(path, "profile.sqlite3"));
  db.exec("DROP TABLE resumes; PRAGMA user_version = 12");
  db.close();
  store = new ProfileStore(path);
  expect(store.listResumes()).toEqual([]);
  expect(store.getFact(fact.id)).toEqual(fact);
});
