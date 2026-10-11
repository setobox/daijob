import { mkdtempSync, rmSync, writeFileSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import type { Job } from "./contracts.ts";

let directory: string;
let store: ProfileStore;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "daijob-jobs-"));
  store = new ProfileStore(directory);
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
const jd = (text: string): NonNullable<Job["jd"]> => ({
  text,
  material: [{ kind: "text", text, importMethod: "paste" }],
  transcriptions: [],
});

it("creates independent durable job sessions and immutable JD revisions, rejects stale edits", () => {
  const general = store.openGeneralSession();
  const a = store.createJob("甲公司 · 前端", jd("Vue 必需"));
  const b = store.createJob("乙公司 · 后端", jd("SQLite 必需"));
  expect(new Set([general.id, a.sessionId, b.sessionId]).size).toBe(3);
  const session = store.openJobSession(a.id);
  store.saveSession({
    ...session,
    history: ["甲岗位对话"],
    draftContent: [{ kind: "text", text: "甲的草稿", importMethod: "typed" }],
  });
  const revised = store.saveJob(a.id, 1, { name: a.name, jd: jd("Vue 和 TypeScript") });
  expect(revised.revision).toBe(2);
  expect(store.saveJob(a.id, 2, { name: a.name, jd: revised.jd })).toEqual(revised);
  expect(() => store.saveJob(a.id, 1, { name: a.name, jd: jd("覆盖") })).toThrow("岗位已变更");
  store.close();
  store = new ProfileStore(directory);
  expect(store.getJob(a.id, 1)).toEqual(a);
  expect(store.getJob(a.id)).toEqual(revised);
  expect(store.getJob(b.id)).toEqual(b);
  expect(store.openJobSession(a.id).history).toEqual(["甲岗位对话"]);
  expect(store.openJobSession(a.id).draftContent[0]).toMatchObject({ text: "甲的草稿" });
  expect(store.openJobSession(b.id).messages).toEqual([]);
  expect(store.openGeneralSession().id).toBe(general.id);
  expect(store.listFacts()).toEqual([]);
});

it("keeps original image transcription and user correction separate, requires all image sources", () => {
  const path = join(directory, "jd.png");
  writeFileSync(
    path,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const asset = store.prepareImage(path);
  store.saveImports([{ kind: "image", asset }]);
  const source = store.saveSource({
    id: "ocr",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: asset.id, revision: 1 } },
    text: "需要 Vne",
  });
  const material: NonNullable<Job["jd"]>["material"] = [
    { kind: "image", asset: { id: asset.id, revision: 1 } },
  ];
  expect(() =>
    store.createJob("截图岗位", { text: "需要 Vue", material, transcriptions: [] }),
  ).toThrow("核对全部图片");
  expect(store.listJobs()).toEqual([]);
  const job = store.createJob("截图岗位", {
    text: "需要 Vue",
    material,
    transcriptions: [{ id: source.id, revision: 1 }],
  });
  expect(job.jd?.text).toBe("需要 Vue");
  expect(store.getSource(source.id)?.text).toBe("需要 Vne");
  expect(() =>
    store.saveJob(job.id, 1, {
      name: job.name,
      jd: { ...job.jd, material: [{ kind: "text", text: "不同来源", importMethod: "paste" }] },
    }),
  ).toThrow("其他图片");
  expect(store.listFacts()).toEqual([]);
});

it("isolates recovery files so saving or restoring another session cannot erase a failed save", () => {
  const a = store.createJob("甲");
  const b = store.createJob("乙");
  const sa = store.openJobSession(a.id);
  const sb = store.openJobSession(b.id);
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail_sessions BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'disk'); END",
    );
    expect(() => store.saveSession({ ...sa, history: ["甲待恢复"] })).toThrow("恢复文件");
    expect(() => store.saveSession({ ...sb, history: ["乙待恢复"] })).toThrow("恢复文件");
    expect(readdirSync(directory).filter((name) => name.endsWith(".json"))).toHaveLength(2);
    db.exec("DROP TRIGGER fail_sessions");
    store.openGeneralSession();
    expect(store.openJobSession(a.id).history).toEqual(["甲待恢复"]);
    expect(readdirSync(directory).filter((name) => name.endsWith(".json"))).toHaveLength(1);
    expect(store.openJobSession(b.id).history).toEqual(["乙待恢复"]);
    expect(readdirSync(directory).filter((name) => name.endsWith(".json"))).toHaveLength(0);
  } finally {
    db.close();
  }
});

it("rejects corrupt persisted workspace links and migrates v8 atomically", () => {
  const fact = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
  store.close();
  const db = new DatabaseSync(join(directory, "profile.sqlite3"));
  db.exec("DROP TABLE job_revisions; PRAGMA user_version = 8");
  db.close();
  store = new ProfileStore(directory);
  expect(store.getFact(fact.id)).toEqual(fact);
  const a = store.createJob("甲");
  const b = store.createJob("乙");
  expect(() =>
    store.saveSession({ ...store.openJobSession(a.id), workspace: { kind: "job", jobId: b.id } }),
  ).toThrow("关联无效");
  expect(() =>
    store.saveSession({ ...store.openJobSession(a.id), workspace: { kind: "general" } }),
  ).toThrow("工作区不能改变");
  expect(readdirSync(directory).filter((name) => name.endsWith(".json"))).toHaveLength(0);
});

it("rolls back a failed v8 migration without modifying the original file", () => {
  const directory2 = mkdtempSync(join(tmpdir(), "daijob-job-migrate-"));
  try {
    const legacy = new ProfileStore(directory2);
    const filename = legacy.filename;
    legacy.close();
    const db = new DatabaseSync(filename);
    db.exec("PRAGMA user_version = 8");
    db.close(); // A conflicting table must fail migration.
    const before = readFileSync(filename);
    expect(() => new ProfileStore(directory2)).toThrow("初始化失败");
    expect(readFileSync(filename)).toEqual(before);
  } finally {
    rmSync(directory2, { recursive: true, force: true });
  }
});
