import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { build } from "vite-plus";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { prepareReview, reviewInteraction, ProfileReviewSchema } from "./review.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import { describeContent } from "../profile/forms.ts";
import type { Session } from "../sessions/contracts.ts";
import { SessionSchema } from "../sessions/contracts.ts";
import type { InputSnapshot } from "../domain/revisions.ts";

const paths: string[] = [];
const stores: ProfileStore[] = [];
function open(path = mkdtempSync(join(tmpdir(), "daijob-submit-"))) {
  if (!paths.includes(path)) paths.push(path);
  const store = new ProfileStore(path);
  stores.push(store);
  return store;
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});
function plan(
  store: ProfileStore,
  count = 8,
  update = false,
  target: "profile" | "resume" = "profile",
) {
  const source = store.saveSource({
    id: "evidence",
    revision: 1,
    kind: "source",
    origin: { kind: "user-statement" },
    text: "本人熟悉这些技能👩‍💻",
  });
  const citation = {
    source: { id: source.id, revision: 1 },
    start: 0,
    end: source.text.length,
    quote: source.text,
  };
  const facts = update
    ? Array.from({ length: count }, (_, i) =>
        store.saveManual({
          type: "skill",
          name: `技能 ${i}`,
          selfAssessment: "了解",
        }),
      )
    : [];
  const inputs: InputSnapshot = [
    { kind: "source", id: source.id, revision: 1 },
    ...facts.map((fact) => ({ kind: "profile" as const, id: fact.id, revision: fact.revision })),
  ];
  const review = prepareReview(
    {
      kind: "profile-plan",
      text: "请核对",
      questions: [],
      changes: Array.from({ length: count }, (_, i) => ({
        id: `item-${i}`,
        target,
        before: facts[i] ? describeContent(facts[i].content) : "",
        reason: "本人自述",
        support: "supported",
        change: {
          ...(facts[i]
            ? { type: "update" as const, target: { id: facts[i].id, revision: 1 } }
            : { type: "create" as const, targetId: `new-${i}` }),
          after: { type: "skill" as const, name: `技能 ${i}`, selfAssessment: "熟悉" },
          sources: [citation],
        },
      })),
    },
    { facts, sources: [source], inputs, taskId: "task", attemptId: "attempt", target },
  );
  let interaction = reviewInteraction(review);
  for (const question of interaction.plan.questions)
    if (question.kind === "change")
      interaction = answerQuestion(interaction, question.id, {
        kind: "change",
        decision: "accept",
        text: question.after,
      });
  interaction = visitQuestion(interaction, interaction.plan.questions.length);
  return store.saveSession({ ...store.openGeneralSession(), profileReview: review, interaction });
}
function exclude(session: Session, ids: number[]) {
  let panel = session.interaction!;
  for (const id of ids)
    panel = answerQuestion(panel, `item-${id}`, { kind: "change", decision: "exclude", text: "" });
  return { ...session, interaction: panel };
}

it("commits five of eight final edits, proposal states and panel together, retaining exact evidence and history", () => {
  const store = open();
  let session = exclude(plan(store, 8, true), [5, 6, 7]);
  session.interaction = answerQuestion(session.interaction!, "item-1", {
    kind: "change",
    decision: "edit",
    text: "名称：技能 1\n自评（不代表项目实践）：可以独立使用",
  });
  const before = store.listFacts();
  expect(before.every((fact) => fact.revision === 1)).toBe(true);
  const result = store.submitProfileReview(session, 1);
  expect(result.outcome).toBe("applied");
  expect(result.facts).toHaveLength(5);
  expect(result.facts[1]?.content).toMatchObject({ selfAssessment: "可以独立使用" });
  expect(before.map((fact) => store.getFact(fact.id)?.revision)).toEqual([2, 2, 2, 2, 2, 1, 1, 1]);
  expect(store.getFact(before[1]!.id, 1)).toEqual(before[1]);
  const saved = store.getSession(session.id)!;
  expect(saved.interaction?.status).toBe("completed");
  expect(
    saved.profileReview?.submission?.proposals.map((proposal) => proposal.state.status),
  ).toEqual([
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "confirmed",
    "rejected",
    "rejected",
    "rejected",
  ]);
  expect(
    saved.profileReview?.submission?.proposals.every((proposal) => proposal.revision === 2),
  ).toBe(true);
  expect(result.facts[0]?.sources).toEqual(saved.profileReview?.proposals[0]?.change.sources);
  expect(store.submitProfileReview(session, 1).outcome).toBe("unchanged");
  const reopened = open(paths[0]);
  expect(reopened.openGeneralSession()).toEqual(saved);
  expect(reopened.submitProfileReview(saved, 1).facts).toEqual([]);
});

it.each(["exclude", "reject"])(
  "%s makes zero business changes and persists a terminal plan",
  (action) => {
    const store = open();
    const session = exclude(plan(store, 2, true), [0, 1]);
    const before = store.listFacts();
    const db = new DatabaseSync(store.filename);
    try {
      const sourceCount = db.prepare("SELECT COUNT(*) AS count FROM source_revisions").get()?.count;
      const result = store.submitProfileReview(
        session,
        1,
        action === "reject" ? "reject" : "confirm",
      );
      expect(result.facts).toEqual([]);
      expect(store.listFacts()).toEqual(before);
      expect(db.prepare("SELECT COUNT(*) AS count FROM source_revisions").get()?.count).toBe(
        sourceCount,
      );
      expect(result.session.interaction?.status).toBe(
        action === "reject" ? "abandoned" : "completed",
      );
      expect(
        result.session.profileReview?.submission?.proposals.every(
          (proposal) => proposal.state.status === "rejected",
        ),
      ).toBe(true);
    } finally {
      db.close();
    }
  },
);

it.each(["source", "fact", "archived", "missing", "excluded-source", "create-collision"])(
  "blocks the entire batch on %s and preserves all decisions",
  (change) => {
    const store = open();
    let session = plan(store, 2, change !== "create-collision");
    if (change === "excluded-source") session = exclude(session, [0]);
    session = store.saveSession(session);
    const db = new DatabaseSync(store.filename);
    try {
      if (change.includes("source")) {
        const source = store.getSource("evidence")!;
        store.saveSource({ ...source, revision: 2, text: "新材料" });
      } else if (change === "create-collision") {
        const fact = store.saveManual({ type: "skill", name: "冲突", selfAssessment: "了解" });
        const collision = { ...fact, id: "new-1" };
        db.prepare("INSERT INTO fact_revisions VALUES (?, ?, ?)").run(
          collision.id,
          1,
          JSON.stringify(collision),
        );
      } else {
        const proposal = session.profileReview!.proposals[1]!;
        if (proposal.change.type !== "update") throw new Error("Expected update");
        const fact = store.getFact(proposal.change.target.id)!;
        if (change === "fact")
          store.saveManual({ ...fact.content, selfAssessment: "新的自评" }, fact);
        else if (change === "missing")
          db.prepare("DELETE FROM fact_revisions WHERE id = ?").run(fact.id);
        else {
          const archived = { ...fact, revision: 2, status: "archived" };
          db.prepare("INSERT INTO fact_revisions VALUES (?, ?, ?)").run(
            fact.id,
            2,
            JSON.stringify(archived),
          );
        }
      }
      const before = store.listFacts();
      expect(() => store.submitProfileReview(session, 1)).toThrow(/过期/);
      expect(store.listFacts()).toEqual(before);
      expect(store.getSession(session.id)).toEqual(session);
    } finally {
      db.close();
    }
  },
);

it.each(["fact", "session"])(
  "rolls back the whole batch on a late %s write failure and allows explicit retry",
  (table) => {
    const store = open();
    const session = plan(store, 2);
    const db = new DatabaseSync(store.filename);
    try {
      db.exec(
        table === "fact"
          ? "CREATE TRIGGER fail BEFORE INSERT ON fact_revisions WHEN NEW.id = 'new-1' BEGIN SELECT RAISE(ABORT, 'injected failure'); END"
          : "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'injected failure'); END",
      );
      expect(() => store.submitProfileReview(session, 1)).toThrow("injected failure");
      expect(store.listFacts()).toEqual([]);
      expect(store.getSession(session.id)).toEqual(session);
      db.exec("DROP TRIGGER fail");
      expect(store.submitProfileReview(session, 1).facts).toHaveLength(2);
    } finally {
      db.close();
    }
  },
);

it("checks old plans, changed proposals, stale summaries and incomplete answers without losing choices", () => {
  const store = open();
  const session = plan(store, 2);
  expect(() => store.submitProfileReview(session, 2)).toThrow("计划版本");
  const pending = structuredClone(session);
  pending.interaction!.progress["item-0"]!.changed = true;
  expect(() => store.submitProfileReview(pending, 1)).toThrow("待核对");
  const forged = structuredClone(session);
  forged.profileReview!.proposals[0]!.revision = 2;
  expect(() => store.submitProfileReview(forged, 1)).toThrow("事实提案");
  const revised = structuredClone(session);
  revised.profileReview!.revision = 2;
  for (const proposal of revised.profileReview!.proposals) proposal.revision = 2;
  revised.interaction!.plan.revision = 2;
  const saved = store.saveSession(revised);
  expect(() => store.submitProfileReview(saved, 2)).toThrow("汇总版本");
  expect(() => store.submitProfileReview(session, 1)).toThrow("计划版本");
  expect(store.listFacts()).toEqual([]);
  expect(store.getSession(session.id)).toEqual(saved);
});

it("rejects a stale session and resume submissions, but ignores unrelated facts", () => {
  const store = open();
  const session = plan(store, 2);
  store.saveManual({ type: "skill", name: "无关技能", selfAssessment: "了解" });
  const saved = store.saveSession({ ...session, history: ["新的会话内容"] });
  expect(() => store.submitProfileReview(session, 1)).toThrow("会话");
  expect(store.submitProfileReview(saved, 1).facts).toHaveLength(2);
  const resumeStore = open();
  const resume = plan(resumeStore, 1, false, "resume");
  expect(() => resumeStore.submitProfileReview(resume, 1)).toThrow("更新对象");
  expect(resumeStore.listFacts()).toEqual([]);
});

it("validates submission receipts and the applied fact history on persisted reads", () => {
  const store = open();
  const { session } = store.submitProfileReview(plan(store, 2), 1);
  const bad = structuredClone(session.profileReview!);
  bad.submission!.proposals[0]!.revision = 9;
  expect(() => ProfileReviewSchema.parse(bad)).toThrow("提交提案");
  const mismatched = structuredClone(session);
  mismatched.interaction!.progress["item-0"]!.answer = {
    kind: "change",
    decision: "edit",
    text: "名称：其他技能\n自评（不代表项目实践）：了解",
  };
  expect(() => SessionSchema.parse(mismatched)).toThrow("最终选择");
  const db = new DatabaseSync(store.filename);
  try {
    db.prepare("DELETE FROM fact_revisions WHERE id = ?").run("new-0");
    expect(() => store.getSession(session.id)).toThrow("提交记录");
  } finally {
    db.close();
  }
});

it("migrates v5 pending plans without granting consent and rolls back invalid migration", () => {
  for (const corrupt of [false, true]) {
    const store = open();
    const session = plan(store, 1);
    store.close();
    stores.splice(stores.indexOf(store), 1);
    const db = new DatabaseSync(store.filename);
    const legacy = JSON.parse(JSON.stringify(session)) as Session;
    delete (legacy.profileReview as Partial<NonNullable<Session["profileReview"]>>).submission;
    legacy.interaction!.plan.target.scope = "只审阅修改；统一确认提交待 P1.19";
    if (corrupt) legacy.profileReview!.proposals[0]!.revision = 9;
    db.prepare("UPDATE sessions SET payload = ? WHERE id = ?").run(
      JSON.stringify(legacy),
      session.id,
    );
    db.exec("DROP TABLE profile_drafts; DROP TABLE job_revisions; PRAGMA user_version = 5");
    db.close();
    const before = readFileSync(store.filename);
    if (corrupt) {
      expect(() => new ProfileStore(paths.at(-1)!)).toThrow("初始化失败");
      expect(readFileSync(store.filename)).toEqual(before);
    } else {
      const reopened = open(paths.at(-1));
      const restored = reopened.openGeneralSession();
      expect(restored.profileReview?.submission).toBeNull();
      expect(restored.interaction?.status).toBe("pending");
      expect(restored.interaction?.progress).toEqual(session.interaction?.progress);
      expect(restored.interaction?.plan.target.scope).toContain("统一更新");
      expect(reopened.listFacts()).toEqual([]);
      expect(reopened.submitProfileReview(restored, 1).facts).toHaveLength(1);
    }
  }
});

it("allows exactly one application from simultaneous independent SQLite connections", async () => {
  const store = open();
  const session = plan(store, 2);
  // Workers run outside Vitest's TypeScript transform. Bundle the current
  // store for both workers so the test is independent of Node's TS flags.
  const bundle = await build({
    configFile: false,
    logLevel: "error",
    ssr: { noExternal: true },
    build: {
      ssr: fileURLToPath(new URL("../profile/store.ts", import.meta.url)),
      target: "node22",
      write: false,
    },
  });
  if (Array.isArray(bundle) || !("output" in bundle)) throw new Error("Expected a store bundle");
  const [chunk] = bundle.output;
  if (bundle.output.length !== 1 || chunk?.type !== "chunk") {
    throw new Error("Expected one JavaScript chunk for the worker");
  }
  const storeUrl = `data:text/javascript;base64,${Buffer.from(chunk.code).toString("base64")}`;
  const workers = [0, 1].map(
    () =>
      new Worker(
        `
    const { parentPort, workerData } = require('node:worker_threads');
    (async () => {
      const { ProfileStore } = await import(workerData.url);
      const store = new ProfileStore(workerData.path);
      parentPort.postMessage('ready');
      parentPort.once('message', () => {
        try { parentPort.postMessage(store.submitProfileReview(workerData.session, 1).outcome); }
        catch (error) { parentPort.postMessage({ error: error.message }); }
        finally { store.close(); }
      });
    })().catch(error => { throw error; });
  `,
        {
          eval: true,
          workerData: { url: storeUrl, path: paths[0], session },
        },
      ),
  );
  try {
    await Promise.all(
      workers.map(
        (worker) =>
          new Promise<void>((resolve, reject) => {
            worker.once("message", () => resolve());
            worker.once("error", reject);
          }),
      ),
    );
    const results = workers.map(
      (worker) =>
        new Promise<unknown>((resolve, reject) => {
          worker.once("message", resolve);
          worker.once("error", reject);
        }),
    );
    for (const worker of workers) worker.postMessage("submit");
    expect(await Promise.all(results)).toEqual(expect.arrayContaining(["applied", "unchanged"]));
    expect(store.listFacts()).toHaveLength(2);
    expect(store.listFacts().every((fact) => fact.revision === 1)).toBe(true);
    expect(store.getSession(session.id)?.revision).toBe(session.revision + 1);
  } finally {
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
});
