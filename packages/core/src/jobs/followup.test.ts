import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { answerQuestion, visitQuestion, updateProgress } from "../interaction/plan.ts";
import { prepareRequirements, requirementsInteraction } from "./requirements.ts";
import { suggestionBefore, suggestionsInteraction, type Suggestion } from "./suggestions.ts";
import { prepareFollowupReview } from "./followup.ts";
import { reviewInteraction } from "../proposals/review.ts";
import { SessionSchema, type Session } from "../sessions/contracts.ts";
import type { ProfileContent } from "../profile/contracts.ts";
import type { ModelChangeSchema } from "../providers/result.ts";
import type { z } from "zod";

let directory: string;
let store: ProfileStore;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "daijob-followup-"));
  store = new ProfileStore(directory);
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
function fixture() {
  const job = store.createJob("补充岗位", {
    text: "Vue Docker",
    material: [{ kind: "text", text: "Vue Docker", importMethod: "typed" }],
    transcriptions: [],
  });
  const docs = store.requirementDocuments(job);
  const requirementReview = prepareRequirements(
    job,
    docs,
    ["Vue", "Docker"].map((text, i) => ({
      id: `r${i}`,
      text,
      category: "required",
      basis: "explicit",
      reason: "原文",
      citations: [{ document: docs[0]!.ref, start: i ? 4 : 0, end: i ? 10 : 3, quote: text }],
    })),
    [],
  );
  let rp = requirementsInteraction(requirementReview);
  for (const q of rp.plan.questions)
    if (q.kind === "change")
      rp = answerQuestion(rp, q.id, { kind: "change", decision: "accept", text: q.after });
  rp = visitQuestion(rp, rp.plan.questions.length);
  store.submitRequirementsReview(
    store.saveSession({
      ...store.openJobSession(job.id),
      requirementsReview: requirementReview,
      interaction: rp,
    }),
    requirementReview.revision,
  );
  const current = store.getJob(job.id)!;
  const fact = store.saveManual({
    type: "project",
    name: "页面",
    contribution: "本人使用 Vue 开发页面",
  });
  const item: Suggestion = {
    id: "unchanged",
    kind: "expression",
    requirements: ["r0"],
    facts: [{ id: fact.id, revision: fact.revision }],
    sources: fact.sources,
    claim: "practice",
    before: suggestionBefore([fact]),
    after: "使用 Vue 开发页面",
    reason: "突出个人贡献",
    support: "supported",
  };
  const review = store.prepareJobSuggestions(
    { id: current.id, revision: current.revision },
    {
      kind: "job-suggestions",
      text: "建议",
      items: [item, { ...item, id: "excluded" }],
      questions: [{ id: "docker", requirements: ["r1"], text: "请补充 Docker 个人部署经历" }],
    },
    [fact],
  );
  let panel = suggestionsInteraction(review);
  panel = answerQuestion(panel, "suggestion/unchanged", {
    kind: "change",
    decision: "edit",
    text: "使用 Vue 完成页面开发",
  });
  panel = answerQuestion(panel, "suggestion/excluded", {
    kind: "change",
    decision: "exclude",
    text: "",
  });
  const base = store.saveSession({
    ...store.openJobSession(job.id),
    suggestionReview: review,
    interaction: panel,
  });
  const started = store.beginJobFollowup(base);
  return { job: current, fact, base, started };
}
function record(session: Session, text = "我负责平台项目的 Docker 部署") {
  const collection = answerQuestion(session.interaction!, "followup/docker", {
    kind: "text",
    text,
  });
  return store.recordJobFollowup(
    store.saveSession({
      ...session,
      interaction: collection,
      jobFollowup: { ...session.jobFollowup!, collection },
    }),
  );
}
function staged(update = false) {
  const f = fixture();
  const noted = record(
    f.started,
    update ? "本人贡献：使用 Vue 和 Docker 开发并部署页面" : undefined,
  );
  if (!update) {
    const session = store.stageJobFollowupManual(noted, {
      type: "project",
      name: "平台",
      contribution: "我负责 Docker 部署",
    });
    return { ...f, session };
  }
  const after: ProfileContent = {
    type: "project",
    name: "页面",
    contribution: "本人使用 Vue 和 Docker 开发并部署页面",
  };
  const flow = noted.jobFollowup!;
  const source = flow.sources[0]!;
  const inputs = [
    ...store.suggestionInputs(f.job, [f.fact]),
    { kind: "source" as const, id: source.id, revision: source.revision },
  ];
  const review = prepareFollowupReview(
    {
      kind: "profile-plan",
      text: "补充",
      questions: [],
      changes: [
        {
          id: "update",
          target: "profile",
          before: suggestionBefore([f.fact]),
          reason: "本人补充",
          support: "supported",
          change: {
            type: "update",
            target: { id: f.fact.id, revision: f.fact.revision },
            after,
            sources: [
              {
                source: { id: source.id, revision: source.revision },
                start: 0,
                end: source.text.length,
                quote: source.text,
              },
            ],
          },
        },
      ],
    },
    {
      facts: [f.fact],
      sources: [source],
      inputs,
      taskId: "followup-task",
      attemptId: "attempt",
      target: "profile",
    },
    [source],
  );
  const session = store.saveSession({
    ...noted,
    profileReview: review,
    jobFollowup: { ...flow, profile: { id: review.id, revision: review.revision } },
    interaction: reviewInteraction(review),
  });
  return { ...f, session };
}
function ready(session: Session, exclude = false) {
  let panel = session.interaction!;
  for (const q of panel.plan.questions) {
    if (q.kind === "single")
      panel = answerQuestion(panel, q.id, { kind: "choice", ids: ["create"], supplement: "" });
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, {
        kind: "change",
        decision: exclude ? "exclude" : "accept",
        text: exclude ? "" : q.after,
      });
  }
  panel = visitQuestion(panel, panel.plan.questions.length);
  return store.saveSession({ ...session, interaction: panel });
}
it("routes the public profile confirmation through the followup return and rejects missing return state", () => {
  const f = staged();
  const session = ready(f.session);
  expect(() =>
    store.submitProfileReview({ ...session, jobFollowup: null }, session.profileReview!.revision),
  ).toThrow("返回进度缺失");
  expect(store.listFacts()).toEqual([f.fact]);
  const result = store.submitProfileReview(session, session.profileReview!.revision);
  expect(result.session.jobFollowup).toBeNull();
  expect(result.session.interaction?.plan.id).toBe(f.base.suggestionReview?.id);
  expect(result.facts).toHaveLength(1);
});
it("collects and resumes optional gap answers without losing original edits or exclusions", () => {
  const f = fixture();
  expect(f.started.jobFollowup?.suspended).toEqual(f.base.interaction);
  expect(f.started.interaction?.plan.target.kind).toBe("profile");
  const saved = record(f.started);
  expect(store.searchFacts({ query: "Docker" }).items).toEqual([]);
  store.close();
  store = new ProfileStore(directory);
  expect(store.getSession(saved.id)?.jobFollowup).toEqual(saved.jobFollowup);
  const returned = store.skipJobFollowup(store.getSession(saved.id)!);
  expect(returned.interaction).toEqual(f.base.interaction);
  expect(returned.jobFollowup).toBeNull();
  expect(store.listFacts()).toEqual([f.fact]);
});
it("confirms supplemental facts, updates the index and revalidates suggestions in one transaction", () => {
  const f = staged();
  const session = ready(f.session);
  expect(store.searchFacts({ query: "Docker" }).items).toEqual([]);
  const result = store.submitJobFollowup(session, session.profileReview!.revision);
  expect(result.facts).toHaveLength(1);
  expect(store.searchFacts({ query: "Docker" }).items.map((hit) => hit.id)).toContain(
    result.facts[0]!.id,
  );
  expect(result.session.jobFollowup).toBeNull();
  expect(result.session.interaction?.plan.id).toBe(f.base.suggestionReview!.id);
  expect(result.session.suggestionReview?.revision).toBe(2);
  expect(result.session.suggestionReview?.facts).toContainEqual(result.facts[0]);
  expect(result.session.interaction?.progress["suggestion/unchanged"]?.answer).toEqual(
    f.base.interaction?.progress["suggestion/unchanged"]?.answer,
  );
  expect(result.session.interaction?.progress["suggestion/excluded"]?.answer).toEqual(
    f.base.interaction?.progress["suggestion/excluded"]?.answer,
  );
  expect(store.getJob(f.job.id)).toEqual(f.job);
  expect(store.submitJobFollowup(session, session.profileReview!.revision).outcome).toBe(
    "unchanged",
  );
});
it("updated referenced facts invalidate affected suggestions but preserve edit drafts", () => {
  const f = staged(true);
  const result = store.submitJobFollowup(ready(f.session), f.session.profileReview!.revision);
  expect(result.facts[0]?.revision).toBe(2);
  expect(result.session.interaction?.progress["suggestion/unchanged"]?.answer).toBeNull();
  expect(result.session.interaction?.progress["suggestion/unchanged"]?.changed).toBe(true);
  expect(result.session.interaction?.progress["suggestion/unchanged"]?.editor).toEqual(
    f.base.interaction?.progress["suggestion/unchanged"]?.editor,
  );
  expect(result.session.suggestionReview?.items[0]?.facts[0]?.revision).toBe(2);
});
it.each(["reject", "exclude"] as const)(
  "returns after %s without writing supplemental facts or changing choices",
  (decision) => {
    const f = staged();
    const session = ready(f.session, decision === "exclude");
    const result = store.submitJobFollowup(
      session,
      session.profileReview!.revision,
      decision === "reject" ? "reject" : "confirm",
    );
    expect(result.facts).toEqual([]);
    expect(store.listFacts()).toEqual([f.fact]);
    expect(result.session.interaction).toEqual(f.base.interaction);
    expect(result.session.suggestionReview).toEqual(f.base.suggestionReview);
  },
);
it.each(["fact", "job", "source"] as const)(
  "blocks the complete submission when %s inputs expire, while rejection still returns",
  (type) => {
    const f = staged();
    const session = ready(f.session);
    if (type === "fact")
      store.saveManual({ type: "project", name: "变化", contribution: "React" }, f.fact);
    if (type === "job") store.saveJob(f.job.id, f.job.revision, { name: "变化岗位", jd: f.job.jd });
    if (type === "source") {
      const source = session.jobFollowup!.sources[0]!;
      store.saveSource({ ...source, revision: source.revision + 1, text: "更新自述" });
    }
    expect(() => store.submitJobFollowup(session, session.profileReview!.revision)).toThrow(
      /过期|变化/,
    );
    expect(store.getSession(session.id)?.jobFollowup).not.toBeNull();
    expect(store.searchFacts({ query: "Docker" }).items).toEqual([]);
    expect(
      store.submitJobFollowup(session, session.profileReview!.revision, "reject").session
        .jobFollowup,
    ).toBeNull();
  },
);
it("rolls back facts, index and return progress when receipt writing fails", () => {
  const f = staged();
  const session = ready(f.session);
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail_followup BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'followup failed'); END",
    );
    expect(() => store.submitJobFollowup(session, session.profileReview!.revision)).toThrow(
      "followup failed",
    );
    expect(store.listFacts()).toEqual([f.fact]);
    expect(store.searchFacts({ query: "Docker" }).items).toEqual([]);
    expect(store.getSession(session.id)?.profileReview?.submission).toBeNull();
    db.exec("DROP TRIGGER fail_followup");
    expect(store.submitJobFollowup(session, session.profileReview!.revision).facts).toHaveLength(1);
  } finally {
    db.close();
  }
});
it("does not overwrite a concurrent session, and rejects forged return plans or sources", () => {
  const f = staged();
  const session = ready(f.session);
  const other = new ProfileStore(directory);
  try {
    other.saveSession({ ...session, history: ["其他进程"] });
  } finally {
    other.close();
  }
  expect(() => store.submitJobFollowup(session, session.profileReview!.revision)).toThrow("会话");
  expect(() => SessionSchema.parse({ ...f.started, workspace: { kind: "general" } })).toThrow();
  expect(() =>
    store.saveSession({
      ...f.started,
      jobFollowup: {
        ...f.started.jobFollowup!,
        suspended: {
          ...f.base.interaction!,
          plan: {
            ...f.base.interaction!.plan,
            target: { kind: "resume", label: "伪造", scope: "伪造" },
          },
        },
      },
    }),
  ).toThrow("返回计划");
});
it("requires saved answers and permits skipping empty followups", () => {
  const f = fixture();
  expect(() => store.recordJobFollowup(f.started)).toThrow("没有补充");
  const panel = updateProgress(f.started.interaction!, "followup/docker", { editing: true });
  const session = store.saveSession({
    ...f.started,
    interaction: panel,
    jobFollowup: { ...f.started.jobFollowup!, collection: panel },
  });
  expect(() => store.recordJobFollowup(session)).toThrow("记录");
  expect(store.skipJobFollowup(session).interaction).toEqual(f.base.interaction);
});
it.each(["self-assessment", "team", "jd", "negative", "planned"] as const)(
  "does not use %s text as new personal Docker practice",
  (type) => {
    const f = fixture();
    const text =
      type === "self-assessment"
        ? "我了解 Docker 基础"
        : type === "team"
          ? "团队负责 Docker 部署"
          : type === "negative"
            ? "我没有负责 Docker 部署"
            : type === "planned"
              ? "我计划负责 Docker 部署"
              : "岗位要求 Docker 部署";
    const noted = record(f.started, text);
    const source = noted.jobFollowup!.sources[0]!;
    const change: z.infer<typeof ModelChangeSchema> = {
      id: "docker",
      target: "profile",
      before: "",
      reason: "候选",
      support: "supported",
      change: {
        type: "create",
        targetId: "new",
        after: { type: "project", name: "平台", contribution: "我负责 Docker 部署" },
        sources: [
          {
            source: { id: source.id, revision: source.revision },
            start: 0,
            end: text.length,
            quote: text,
          },
        ],
      },
    };
    const review = prepareFollowupReview(
      { kind: "profile-plan", text: "候选", changes: [change], questions: [] },
      {
        facts: [],
        sources: [source],
        inputs: [{ kind: "source", id: source.id, revision: source.revision }],
        taskId: "t",
        attemptId: "a",
        target: "profile",
      },
      type === "jd" ? [] : [source],
    );
    expect(review.changes).toEqual([]);
    expect(review.questions).toHaveLength(1);
  },
);
it.each([false, true])(
  "migrates schema 11 without losing existing progress and rolls back invalid followup state (%s)",
  (invalid) => {
    const f = fixture();
    const db = new DatabaseSync(store.filename);
    store.close();
    const { jobFollowup: _flow, ...legacy } = f.started;
    legacy.interaction = f.base.interaction;
    const payload = JSON.stringify(invalid ? { ...legacy, jobFollowup: { id: "broken" } } : legacy);
    db.prepare("UPDATE sessions SET payload = ? WHERE id = ?").run(payload, f.base.id);
    db.exec("PRAGMA user_version = 11");
    try {
      if (invalid) {
        expect(() => new ProfileStore(directory)).toThrow("初始化失败");
        expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(11);
        expect(
          db.prepare("SELECT payload FROM sessions WHERE id = ?").get(f.base.id)?.payload,
        ).toBe(payload);
        db.prepare("UPDATE sessions SET payload = ? WHERE id = ?").run(
          JSON.stringify(legacy),
          f.base.id,
        );
      }
      store = new ProfileStore(directory);
      expect(store.getSession(f.base.id)?.jobFollowup).toBeNull();
      expect(store.getSession(f.base.id)?.interaction).toEqual(f.base.interaction);
      expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(13);
    } finally {
      db.close();
    }
  },
);
