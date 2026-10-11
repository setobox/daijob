import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, afterEach, it, expect } from "vite-plus/test";
import { makeTask } from "../../testing/fixtures.ts";
import { ProfileStore } from "../profile/store.ts";
import { answerQuestion, visitQuestion, updateProgress } from "../interaction/plan.ts";
import { editor } from "../../terminal/editor.ts";
import { JobSchema, type Job } from "./contracts.ts";
import { parseProviderResult } from "../providers/result.ts";
import { newSession, SessionSchema } from "../sessions/contracts.ts";
import {
  prepareRequirements,
  requirementsInteraction,
  reviewedRequirements,
  requirementText,
  validateRequirements,
  additionId,
  type Requirement,
  type RequirementDocument,
} from "./requirements.ts";

let directory: string;
let store: ProfileStore;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "daijob-requirements-"));
  store = new ProfileStore(directory);
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
const raw = "必需熟悉 Vue；TypeScript 加分；负责前端开发；本科；可能涉及协作👩‍💻";
function job() {
  return store.createJob("甲 · 前端", {
    text: raw,
    material: [{ kind: "text", text: raw, importMethod: "paste" }],
    transcriptions: [],
  });
}
function item(doc: RequirementDocument, id = "vue", quote = "Vue"): Requirement {
  const start = doc.text.indexOf(quote);
  return {
    id,
    category: "required",
    basis: "explicit",
    text: quote,
    reason: "引用 JD 原文",
    citations: [{ document: doc.ref, start, end: start + quote.length, quote }],
  };
}
function draft(a: Job, items?: Requirement[]) {
  const docs = store.requirementDocuments(a);
  const review = prepareRequirements(a, docs, items ?? [item(docs[0]!)], []);
  let panel = requirementsInteraction(review);
  for (const question of panel.plan.questions)
    if (question.kind === "change")
      panel = answerQuestion(panel, question.id, {
        kind: "change",
        decision: "accept",
        text: question.after,
      });
  panel = visitQuestion(panel, panel.plan.questions.length);
  return {
    docs,
    review,
    panel,
    session: store.saveSession({
      ...store.openJobSession(a.id),
      requirementsReview: review,
      interaction: panel,
    }),
  };
}
it("requires exact UTF-16 citations from this job and rejects ungrounded, duplicate and wrong-purpose results", () => {
  const a = job();
  const docs = store.requirementDocuments(a);
  const valid = item(docs[0]!, "emoji", "👩‍💻");
  expect(() => validateRequirements([valid], docs)).not.toThrow();
  expect(() =>
    validateRequirements([{ ...valid, citations: [{ ...valid.citations[0]!, start: 0 }] }], docs),
  ).toThrow("引用无效");
  const b = store.createJob("乙", a.jd);
  expect(() => validateRequirements([item(store.requirementDocuments(b)[0]!)], docs)).toThrow(
    "引用无效",
  );
  const result = { kind: "job-requirements", text: "待核对", items: [valid], questions: [] };
  expect(parseProviderResult(JSON.stringify(result), "job-requirements")).toEqual(result);
  expect(() => parseProviderResult(JSON.stringify(result), "profile-plan")).toThrow("用途");
  expect(() =>
    parseProviderResult(JSON.stringify({ ...result, items: [valid, valid] }), "job-requirements"),
  ).toThrow("重复");
});
it("commits edits, deletion and grounded additions together, preserves inference and historical JD", () => {
  const a = job();
  const docs = store.requirementDocuments(a);
  const inferred = {
    ...item(docs[0]!, "collaboration", "协作"),
    basis: "inferred" as const,
    category: "responsibility" as const,
  };
  const d = draft(a, [item(docs[0]!), item(docs[0]!, "ts", "TypeScript"), inferred]);
  let panel = answerQuestion(d.panel, "requirement/vue", {
    kind: "change",
    decision: "edit",
    text: requirementText(d.review.items[0]!).replace("要求：Vue", "要求：熟悉 Vue 开发"),
  });
  panel = answerQuestion(panel, "requirement/ts", {
    kind: "change",
    decision: "exclude",
    text: "",
  });
  panel = answerQuestion(panel, additionId, {
    kind: "text",
    text: "分类：硬性条件\n依据：JD 明示\n要求：本科\n原文：本科",
  });
  expect(store.getJob(a.id)?.requirements).toBeNull();
  const request = { ...d.session, interaction: panel };
  const saved = store.submitRequirementsReview(request, d.review.revision);
  const current = store.getJob(a.id)!;
  expect(current.revision).toBe(2);
  expect(current.requirements?.items.map((item) => [item.text, item.basis])).toEqual([
    ["熟悉 Vue 开发", "explicit"],
    ["协作", "inferred"],
    ["本科", "explicit"],
  ]);
  expect(saved.requirementsReview?.submission).toBe("confirmed");
  expect(store.getJob(a.id, 1)?.requirements).toBeNull();
  expect(store.submitRequirementsReview(request, 1)).toEqual(saved);
  expect(store.getJob(a.id)?.revision).toBe(2);
  expect(store.listFacts()).toEqual([]);
  store.close();
  store = new ProfileStore(directory);
  expect(store.openJobSession(a.id).interaction?.status).toBe("completed");
  expect(store.getJob(a.id)?.requirements?.items).toEqual(current.requirements?.items);
});
it("blocks the entire confirmation on invalid additions, incomplete review or unvisited summary", () => {
  const a = job();
  const d = draft(a);
  const invalid = answerQuestion(d.panel, additionId, {
    kind: "text",
    text: "分类：必需项\n依据：JD 明示\n要求：十年经验\n原文：十年经验",
  });
  expect(() => store.submitRequirementsReview({ ...d.session, interaction: invalid }, 1)).toThrow(
    "精确片段",
  );
  expect(() =>
    store.submitRequirementsReview({ ...d.session, interaction: visitQuestion(d.panel, 0) }, 1),
  ).toThrow("汇总");
  expect(() =>
    store.submitRequirementsReview(
      { ...d.session, interaction: updateProgress(d.panel, "requirement/vue", { answer: null }) },
      1,
    ),
  ).toThrow("待回答");
  expect(store.getJob(a.id)?.requirements).toBeNull();
  expect(store.getSession(a.sessionId)?.requirementsReview?.submission).toBeNull();
});
it.each(["job", "session"] as const)(
  "rolls back the job and consent receipt when %s writing fails",
  (target) => {
    const a = job();
    const d = draft(a);
    const db = new DatabaseSync(store.filename);
    try {
      db.exec(
        target === "job"
          ? "CREATE TRIGGER fail BEFORE INSERT ON job_revisions BEGIN SELECT RAISE(ABORT, 'write failed'); END"
          : "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'write failed'); END",
      );
      expect(() => store.submitRequirementsReview(d.session, 1)).toThrow("write failed");
      expect(store.getJob(a.id)?.revision).toBe(1);
      expect(store.getSession(a.sessionId)?.requirementsReview?.submission).toBeNull();
      db.exec("DROP TRIGGER fail");
      store.submitRequirementsReview(d.session, 1);
      expect(store.getJob(a.id)?.revision).toBe(2);
    } finally {
      db.close();
    }
  },
);
it("marks confirmed requirements stale after JD edits and blocks pending stale reviews without losing answers", () => {
  const a = job();
  const d = draft(a);
  store.saveJob(a.id, 1, { name: a.name, jd: { ...a.jd!, text: "需要 React" } });
  expect(() => store.submitRequirementsReview(d.session, 1)).toThrow("过期");
  const restored = store.openJobSession(a.id);
  expect(restored.interaction?.error).toContain("过期");
  expect(restored.interaction?.progress["requirement/vue"]?.answer).toEqual(
    d.panel.progress["requirement/vue"]?.answer,
  );
  store.submitRequirementsReview(restored, 1, "reject");
  const b = job();
  const bd = draft(b);
  store.submitRequirementsReview(bd.session, 1);
  const saved = store.getJob(b.id)!;
  expect(store.saveJob(b.id, 2, { name: "更名", jd: saved.jd }).requirements?.status).toBe(
    "confirmed",
  );
  expect(
    store.saveJob(b.id, 3, { name: "更名", jd: { ...saved.jd!, text: "React" } }).requirements
      ?.status,
  ).toBe("stale");
  expect(store.getJob(b.id, 2)?.requirements?.status).toBe("confirmed");
});
it("keeps unchanged discussion answers, requires changed items again and never upgrades a previous inference", () => {
  const a = job();
  const docs = store.requirementDocuments(a);
  const inferred = { ...item(docs[0]!, "infer", "协作"), basis: "inferred" as const };
  const d = draft(a, [item(docs[0]!), inferred]);
  const edit = updateProgress(d.panel, additionId, { editor: editor("未记录补充"), editing: true });
  const revised = prepareRequirements(
    a,
    docs,
    [d.review.items[0]!, { ...inferred, basis: "explicit", text: "协作能力" }],
    [],
    d.review,
  );
  const panel = requirementsInteraction(revised, edit);
  expect(panel.progress["requirement/vue"]?.answer).toEqual(
    d.panel.progress["requirement/vue"]?.answer,
  );
  expect(panel.progress["requirement/infer"]?.answer).toBeNull();
  expect(panel.progress["requirement/infer"]?.changed).toBe(true);
  expect(revised.items[1]?.basis).toBe("inferred");
  expect(panel.progress[additionId]?.editor.text).toBe("未记录补充");
  expect(() => reviewedRequirements(revised, panel, docs)).toThrow("待回答");
});
it("preserves deletion and permits an explicitly confirmed empty requirement set, rejects abandonment without writes", () => {
  const a = job();
  const d = draft(a);
  const panel = answerQuestion(d.panel, "requirement/vue", {
    kind: "change",
    decision: "exclude",
    text: "",
  });
  store.submitRequirementsReview({ ...d.session, interaction: panel }, 1);
  expect(store.getJob(a.id)?.requirements?.items).toEqual([]);
  const b = job();
  const bd = draft(b);
  store.submitRequirementsReview(bd.session, 1, "reject");
  expect(store.getJob(b.id)?.revision).toBe(1);
  expect(store.getSession(b.sessionId)?.interaction?.status).toBe("abandoned");
});
it("supports image transcription citations and expires reviews when that source is revised", () => {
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
    text: raw,
    origin: { kind: "image-transcription", asset: { id: asset.id, revision: 1 } },
  });
  const a = store.createJob("截图岗位", {
    text: raw,
    material: [{ kind: "image", asset: { id: asset.id, revision: 1 } }],
    transcriptions: [{ id: source.id, revision: 1 }],
  });
  const d = draft(a, [item(store.requirementDocuments(a)[1]!)]);
  store.submitRequirementsReview(d.session, 1);
  expect(store.getJob(a.id)?.requirements?.items[0]?.citations[0]?.document.kind).toBe("source");
  store.saveSource({ ...source, revision: 2, text: "原文修订" });
  expect(store.getJob(a.id)?.requirements?.status).toBe("stale");
});
it("rejects cross-session plans, forged input snapshots and consent, and reads pre-P2.2 payloads", () => {
  const a = job();
  const d = draft(a);
  const b = job();
  expect(() =>
    store.saveSession({
      ...store.openJobSession(b.id),
      requirementsReview: d.review,
      interaction: d.panel,
    }),
  ).toThrow();
  expect(() =>
    store.saveSession({ ...d.session, requirementsReview: { ...d.review, inputs: [] } }),
  ).toThrow();
  expect(() =>
    store.saveSession({
      ...d.session,
      requirementsReview: { ...d.review, submission: "confirmed" },
      interaction: { ...d.panel, status: "completed" },
    }),
  ).toThrow("确认记录缺失");
  const { requirements: _requirements, ...legacyJob } = a;
  const { requirementsReview: _review, ...legacySession } = newSession();
  expect(JobSchema.parse(legacyJob).requirements).toBeNull();
  expect(SessionSchema.parse(legacySession).requirementsReview).toBeNull();
});

it("expires historical analyses on requirement confirmation or JD revision without replacing their results", () => {
  const a = job();
  const d = draft(a);
  const task = makeTask({
    purpose: "job-requirements",
    owner: { sessionId: a.sessionId, workspace: { kind: "job", jobId: a.id } },
    inputs: [{ kind: "job", id: a.id, revision: 1 }],
    lastSequence: 3,
    state: {
      status: "succeeded",
      result: { kind: "job-requirements-review", id: "result", revision: 1 },
    },
  });
  const session = store.saveSession({
    ...d.session,
    tasks: [{ task, text: "旧分析", viewOwner: "job" }],
  });
  store.submitRequirementsReview(session, 1);
  expect(store.getSession(a.sessionId)?.tasks[0]?.task.state).toMatchObject({
    status: "expired",
    previousResult: { id: "result" },
  });
  expect(store.getSession(a.sessionId)?.tasks[0]?.text).toBe("旧分析");
});
it("rejects stale concurrent confirmation and altered plans while preserving the stored draft", () => {
  const a = job();
  const d = draft(a);
  const concurrent = new ProfileStore(directory);
  try {
    const changed = concurrent.saveSession({ ...d.session, history: ["并发消息"] });
    expect(() => store.submitRequirementsReview(d.session, 1)).toThrow("会话");
    const forged = {
      ...changed,
      interaction: {
        ...d.panel,
        plan: { ...d.panel.plan, questions: d.panel.plan.questions.slice(1) },
        progress: { [additionId]: d.panel.progress[additionId] },
        index: 1,
      },
    };
    expect(() => store.submitRequirementsReview(forged, 1)).toThrow();
    expect(store.getJob(a.id)?.requirements).toBeNull();
    store.submitRequirementsReview(changed, 1);
    expect(concurrent.submitRequirementsReview(changed, 1).requirementsReview?.submission).toBe(
      "confirmed",
    );
    expect(store.getJob(a.id)?.revision).toBe(2);
  } finally {
    concurrent.close();
  }
});
