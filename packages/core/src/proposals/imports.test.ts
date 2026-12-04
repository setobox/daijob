import { mkdtempSync, rmSync, existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { extractionReview, reviewInteraction, reviewedProposals, prepareReview } from "./review.ts";
import { importDecisionId, importIdentity, mergeImportContent } from "./imports.ts";
import { answerQuestion, visitQuestion, updateProgress } from "../interaction/plan.ts";
import { editor } from "../interaction/editor.ts";
import type { Session } from "../sessions/contracts.ts";
import { SessionSchema } from "../sessions/contracts.ts";
import type { ProfileContent } from "../profile/contracts.ts";
import { describeContent } from "../profile/forms.ts";
import type { ExtractionBatch } from "../sources/extraction.ts";

const paths: string[] = [];
const stores: ProfileStore[] = [];
function open(path = mkdtempSync(join(tmpdir(), "daijob-import-review-"))) {
  if (!paths.includes(path)) paths.push(path);
  const store = new ProfileStore(path);
  stores.push(store);
  return store;
}
function close(store: ProfileStore) {
  store.close();
  stores.splice(stores.indexOf(store), 1);
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});
function staged(store: ProfileStore, count = 3) {
  const source = store.saveSource({
    id: "raw",
    revision: 1,
    kind: "source",
    origin: { kind: "file", filename: "中文 原文.md", format: "markdown" },
    text: "本人熟悉 Vue、TS 与 SQLite👩‍💻",
  });
  const citation = {
    source: { id: source.id, revision: 1 },
    start: 0,
    end: source.text.length,
    quote: source.text,
  };
  const batch: ExtractionBatch = {
    id: "batch",
    revision: 1,
    taskId: "task",
    attemptId: "attempt",
    purpose: "提取个人资料",
    status: "unreviewed",
    sources: [],
    questions: [],
    candidates: ["Vue", "TS", "SQLite"].slice(0, count).map((name) => ({
      id: name,
      content: { type: "skill", name, selfAssessment: "熟悉" },
      sources: [citation],
      reason: "原文自述",
      support: "supported",
    })),
  };
  const review = extractionReview(
    batch,
    [{ kind: "source", id: source.id, revision: 1 }],
    store.listFacts(),
    [source],
  );
  return store.saveSession({
    ...store.openGeneralSession(),
    extractions: [batch],
    profileReview: review,
    interaction: reviewInteraction(review),
  });
}
function choose(session: Session, choices: string[]): Session {
  let panel = session.interaction!;
  for (const [index, item] of session.profileReview!.changes.entries()) {
    panel = answerQuestion(panel, importDecisionId(item.id), {
      kind: "choice",
      ids: [choices[index]!],
      supplement: "",
    });
    const question = panel.plan.questions.find((question) => question.id === item.id);
    if (question?.kind !== "change") throw new Error("Missing change question");
    panel = answerQuestion(panel, item.id, {
      kind: "change",
      decision: "accept",
      text: question.after,
    });
  }
  return { ...session, interaction: visitQuestion(panel, panel.plan.questions.length) };
}

it.each([
  {
    type: "education",
    formatVersion: 2,
    name: "大学",
    degree: "本科",
    fullTime: true,
    period: { start: "2018-09", end: "2022-07" },
    experiences: [{ id: "school", text: "在校经历" }],
  },
  { type: "certificate", formatVersion: 2, name: "CET-4", awardedAt: "2018-12" },
  {
    type: "project",
    formatVersion: 2,
    name: "项目",
    descriptions: [{ id: "personal", text: "本人编码", attribution: "personal" }],
    achievements: [{ id: "team", text: "团队上线", attribution: "team" }],
  },
] satisfies ProfileContent[])(
  "stages and explicitly reviews versioned $type imports without auto-confirming facts",
  (content) => {
    const store = open();
    const staged = store.stageManualImport(store.openGeneralSession(), content, [
      { kind: "text", text: "本人提供的原始材料", importMethod: "typed" },
    ]);
    expect(store.listFacts()).toEqual([]);
    expect(staged.interaction?.status).toBe("pending");
    const selected = choose(staged, ["create"]);
    const question = selected.interaction!.plan.questions.find(
      (question) => question.id === "manual-candidate",
    );
    expect(question?.kind === "change" && question.after).toBe(describeContent(content));
    const confirmed = store.submitProfileReview(selected, 1);
    expect(confirmed.facts[0]?.content).toEqual(content);
    expect(store.submitProfileReview(confirmed.session, 1).outcome).toBe("unchanged");
    expect(store.listProfileDrafts()).toEqual([]);
  },
);
it("recognizes conservative identities across Unicode and case without treating skills as projects", () => {
  expect(importIdentity({ type: "skill", name: " ＶＵＥ ", selfAssessment: "了解" })).toBe(
    importIdentity({ type: "skill", name: "vue", selfAssessment: "熟悉" }),
  );
  expect(importIdentity({ type: "skill", name: "Vue", selfAssessment: "了解" })).not.toBe(
    importIdentity({ type: "project", name: "Vue", contribution: "开发" }),
  );
  expect(
    mergeImportContent(
      { type: "project", name: "项目", role: "开发", contribution: "前端", teamOutcome: "上线" },
      { type: "project", name: "项目", role: "维护", contribution: "前端\n后端" },
    ),
  ).toEqual({
    type: "project",
    name: "项目",
    role: "开发\n维护",
    contribution: "前端\n后端",
    teamOutcome: "上线",
  });
});
it("keeps a reviewed incoming period coherent instead of combining it with the old endpoint", () => {
  expect(
    mergeImportContent(
      {
        type: "employment",
        formatVersion: 2,
        employer: "公司",
        role: "工程师",
        period: { start: "2020-01", end: "2021-01" },
      },
      {
        type: "employment",
        formatVersion: 2,
        employer: "公司",
        role: "工程师",
        period: { start: "2023-12", current: true },
      },
    ),
  ).toMatchObject({ period: { start: "2023-12", current: true } });
});
it("stages candidates outside confirmed facts, then merges, creates and ignores atomically with both source chains", () => {
  const store = open();
  const old = store.saveManual({ type: "skill", name: "vue", selfAssessment: "了解" });
  let session = staged(store);
  expect(store.listFacts()).toEqual([old]);
  expect(session.profileReview!.importReview!.matches[0]!.facts).toEqual([old]);
  session = choose(session, [`merge/${old.id}`, "create", "ignore"]);
  const result = store.submitProfileReview(session, 1);
  expect(result.facts).toHaveLength(2);
  expect(store.getFact(old.id)?.content).toMatchObject({
    name: "vue",
    selfAssessment: "了解\n熟悉",
  });
  expect(store.getFact(old.id)?.sources).toEqual([
    ...old.sources,
    ...session.extractions[0]!.candidates[0]!.sources,
  ]);
  expect(store.getFact(old.id, 1)).toEqual(old);
  expect(store.listFacts()).toHaveLength(2);
  expect(
    result.session.profileReview?.submission?.proposals.map((proposal) => proposal.state.status),
  ).toEqual(["confirmed", "confirmed", "rejected"]);
  expect(store.submitProfileReview(session, 1).outcome).toBe("unchanged");
  close(store);
  const reopened = open(paths[0]);
  expect(reopened.openGeneralSession()).toEqual(result.session);
});
it("allows explicit independent creation of a repeated import, final merge edits and zero-write ignore/reject", () => {
  const store = open();
  const old = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
  let session = choose(staged(store, 1), ["create"]);
  expect(store.submitProfileReview(session, 1).facts[0]?.id).not.toBe(old.id);
  // A fresh material import detects all active copies, leaving target choice to the user.
  session = store.stageManualImport(
    store.openGeneralSession(),
    { type: "skill", name: "Vue", selfAssessment: "可独立使用" },
    [{ kind: "text", text: "本人可独立使用 Vue", importMethod: "typed" }],
  );
  expect(session.profileReview?.importReview?.matches[0]?.facts).toHaveLength(2);
  session = choose(session, [`merge/${old.id}`]);
  session.interaction = answerQuestion(session.interaction!, "manual-candidate", {
    kind: "change",
    decision: "edit",
    text: "名称：Vue\n自评（不代表项目实践）：本人核对后的最终自评",
  });
  expect(store.submitProfileReview(session, 1).facts[0]?.content).toMatchObject({
    selfAssessment: "本人核对后的最终自评",
  });
  for (const reject of [false, true]) {
    const before = store.listFacts();
    const next = store.stageManualImport(
      store.openGeneralSession(),
      { type: "skill", name: "Vue", selfAssessment: "精通" },
      [{ kind: "text", text: "用户材料", importMethod: "typed" }],
    );
    expect(
      store.submitProfileReview(choose(next, ["ignore"]), 1, reject ? "reject" : "confirm").facts,
    ).toEqual([]);
    expect(store.listFacts()).toEqual(before);
  }
});
it.each(["fact", "source", "new-duplicate"])(
  "rechecks %s after restart and blocks the entire batch, including ignored matches",
  (change) => {
    const store = open();
    const old = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
    const session = store.saveSession(choose(staged(store), ["ignore", "create", "create"]));
    if (change === "fact") store.saveManual({ ...old.content, selfAssessment: "变化" }, old);
    else if (change === "source")
      store.saveSource({ ...store.getSource("raw")!, revision: 2, text: "材料修订" });
    else store.saveManual({ type: "skill", name: "TS", selfAssessment: "了解" });
    const before = store.listFacts();
    close(store);
    const reopened = open(paths[0]);
    const restored = reopened.openGeneralSession();
    expect(restored.interaction?.progress).toEqual(session.interaction?.progress);
    expect(restored.profileReview?.submission).toBeNull();
    expect(() => reopened.submitProfileReview(restored, 1)).toThrow("过期");
    expect(reopened.listFacts()).toEqual(before);
  },
);
it("recovers saved answers, unfinished Unicode edits and sources without consent or network requests", () => {
  const store = open();
  const session = staged(store, 1);
  let panel = answerQuestion(session.interaction!, importDecisionId("Vue"), {
    kind: "choice",
    ids: ["create"],
    supplement: "",
  });
  panel = updateProgress(panel, "Vue", {
    editor: editor("名称：Vue\n自评（不代表项目实践）：中文👩‍💻未完"),
    editing: true,
    editorTop: 1,
    sourceOpen: true,
  });
  const saved = store.saveSession({ ...session, interaction: panel });
  close(store);
  const reopened = open(paths[0]);
  expect(reopened.openGeneralSession()).toEqual(saved);
  expect(reopened.listFacts()).toEqual([]);
  expect(() => reopened.submitProfileReview(saved, 1)).toThrow("待核对");
});
it("retains same-batch duplicate candidates and raw quotes while presenting one explicit combined review", () => {
  const store = open();
  const session = staged(store, 1);
  const batch = structuredClone(session.extractions[0]!);
  batch.candidates.push({
    ...batch.candidates[0]!,
    id: "vue-again",
    content: { type: "skill", name: "vue", selfAssessment: "可独立使用" },
  });
  const review = extractionReview(
    batch,
    session.profileReview!.inputs,
    [],
    [store.getSource("raw")!],
  );
  expect(review.importReview?.matches[0]?.candidateIds).toEqual(["Vue", "vue-again"]);
  expect(review.changes[0]?.change.after).toMatchObject({ selfAssessment: "熟悉\n可独立使用" });
  expect(reviewInteraction(review).plan.questions[0]?.description).toContain("同批同名");
  expect(batch.candidates).toHaveLength(2);
  expect(store.listFacts()).toEqual([]);
});
it("does not treat custom operation text as merge consent and rejects tampered receipts", () => {
  const store = open();
  let session = choose(staged(store, 1), ["create"]);
  session.interaction = answerQuestion(session.interaction!, importDecisionId("Vue"), {
    kind: "text",
    text: "随便处理",
  });
  expect(() =>
    reviewedProposals(session.profileReview!, session.interaction!, session.profileReview!.inputs),
  ).toThrow("明确");
  session = choose(session, ["create"]);
  const saved = store.submitProfileReview(session, 1).session;
  const bad = structuredClone(saved);
  bad.profileReview!.submission!.proposals[0]!.change.after = {
    type: "skill",
    name: "捏造",
    selfAssessment: "精通",
  };
  expect(() => SessionSchema.parse(bad)).toThrow("最终选择");
});
it("rolls back manual staging failures with original material and form still retryable", () => {
  const store = open();
  const session = store.openGeneralSession();
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'staging failed'); END",
    );
    expect(() =>
      store.stageManualImport(session, { type: "skill", name: "Vue", selfAssessment: "熟悉" }, [
        { kind: "text", text: "熟悉 Vue", importMethod: "typed" },
      ]),
    ).toThrow("staging failed");
    expect(db.prepare("SELECT COUNT(*) AS n FROM source_revisions").get()?.n).toBe(0);
    expect(store.getSession(session.id)).toEqual(session);
    expect(store.listFacts()).toEqual([]);
  } finally {
    db.close();
  }
});
it("writes an atomic recovery draft on failed progress save, reopens it without applying, and removes it after success", () => {
  const store = open();
  const session = staged(store, 1);
  const next = choose(session, ["create"]);
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'write failed'); END",
    );
    expect(() => store.saveSession(next)).toThrow("恢复文件");
    const recoveryPath = join(paths[0]!, "session-recovery.json");
    expect(JSON.parse(readFileSync(recoveryPath, "utf8"))).toEqual(next);
    expect(store.getSession(session.id)).toEqual(session);
    expect(store.listFacts()).toEqual([]);
    db.exec("DROP TRIGGER fail");
    close(store);
    const reopened = open(paths[0]);
    const restored = reopened.openGeneralSession();
    expect(restored.interaction).toEqual(next.interaction);
    expect(restored.interaction?.status).toBe("pending");
    expect(existsSync(recoveryPath)).toBe(false);
    expect(reopened.listFacts()).toEqual([]);
    expect(reopened.submitProfileReview(restored, 1).facts).toHaveLength(1);
  } finally {
    db.close();
  }
});
it("rolls back a failed mixed import submission and retains choices for an explicit retry", () => {
  const store = open();
  const old = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
  const session = store.saveSession(choose(staged(store, 2), [`merge/${old.id}`, "create"]));
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE INSERT ON fact_revisions WHEN NEW.id = 'candidate/batch/TS' BEGIN SELECT RAISE(ABORT, 'write failed'); END",
    );
    expect(() => store.submitProfileReview(session, 1)).toThrow("write failed");
    expect(store.listFacts()).toEqual([old]);
    expect(store.getSession(session.id)).toEqual(session);
    db.exec("DROP TRIGGER fail");
    expect(store.submitProfileReview(session, 1).facts).toHaveLength(2);
  } finally {
    db.close();
  }
});

it("keeps import operation choices through discussion while changed candidate content needs review", () => {
  const store = open();
  const session = choose(staged(store, 2), ["create", "ignore"]);
  const previous = session.profileReview!;
  const revisedChanges = structuredClone(previous.changes);
  revisedChanges[0]!.change.after = { type: "skill", name: "Vue", selfAssessment: "仅了解" };
  const revised = prepareReview(
    { kind: "profile-plan", text: "讨论后核对", changes: revisedChanges, questions: [] },
    {
      facts: [],
      sources: [store.getSource("raw")!],
      inputs: previous.inputs,
      taskId: "discussion",
      attemptId: "second",
      target: "profile",
      previous,
    },
  );
  const panel = reviewInteraction(revised, session.interaction);
  expect(revised.importReview?.batchId).toBe(previous.importReview?.batchId);
  expect(panel.progress[importDecisionId("TS")]?.answer).toEqual(
    session.interaction?.progress[importDecisionId("TS")]?.answer,
  );
  expect(panel.progress.TS?.answer).toEqual(session.interaction?.progress.TS?.answer);
  expect(panel.progress.Vue?.answer).toBeNull();
  expect(panel.progress.Vue?.changed).toBe(true);
  expect(store.listFacts()).toEqual([]);
});

it.each([false, true])(
  "migrates v6 pending import state with corruption=%s without modifying original data on failure",
  (corrupt) => {
    const store = open();
    const session = staged(store, 1);
    close(store);
    const db = new DatabaseSync(join(paths[0]!, "profile.sqlite3"));
    try {
      db.exec("DROP TABLE profile_drafts; DROP TABLE job_revisions; PRAGMA user_version = 6");
      if (corrupt) db.prepare("UPDATE sessions SET payload = '{}' WHERE id = ?").run(session.id);
      const before = readFileSync(join(paths[0]!, "profile.sqlite3"));
      if (corrupt) {
        expect(() => new ProfileStore(paths[0]!)).toThrow("初始化失败");
        expect(readFileSync(join(paths[0]!, "profile.sqlite3"))).toEqual(before);
        expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(6);
      } else {
        const reopened = open(paths[0]);
        expect(reopened.openGeneralSession()).toEqual(session);
        expect(reopened.listFacts()).toEqual([]);
        expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(13);
      }
    } finally {
      db.close();
    }
  },
);
