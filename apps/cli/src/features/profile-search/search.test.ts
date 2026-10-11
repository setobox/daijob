import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { emptyProfileDraft } from "../profile/document.ts";
import { prepareReview, reviewInteraction } from "../proposals/review.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";

let path: string;
let store: ProfileStore;
beforeEach(() => {
  path = mkdtempSync(join(tmpdir(), "daijob-search-"));
  store = new ProfileStore(path);
});
afterEach(() => {
  store.close();
  rmSync(path, { recursive: true, force: true });
});
const skill = (name: string) =>
  store.saveManual({ type: "skill", name, selfAssessment: "了解基础操作" });
const ids = (query: string) => store.searchFacts({ query }).items.map((fact) => fact.id);
function archive(fact: ConfirmedFact) {
  return store.applyProfileChange({
    id: fact.id,
    expectedRevision: fact.revision,
    content: fact.content,
    sources: fact.sources,
    status: "archived",
  });
}

it.each([
  ["JavaScript", "JS"],
  ["js", "javascript"],
  ["TypeScript", "ＴＳ"],
  ["Node.js", "nodejs"],
  ["Vue.js", "vue"],
  ["ReactJS", "react.js"],
  ["PostgreSQL", "postgres"],
  ["K8s", "kubernetes"],
  ["人工智能", "AI"],
  ["AI", "人工智能"],
  ["机器学习", "ML"],
  ["自然语言处理", "nlp"],
  [".NET", "dotnet"],
])("finds confirmed %s with alias %s without rewriting its content or evidence", (name, query) => {
  const fact = skill(name);
  expect(store.searchFacts({ query }).items).toEqual([fact]);
  expect(store.getFact(fact.id)).toEqual(fact);
});
it("matches short words, fullwidth/case variants and contiguous Chinese inside mixed text", () => {
  const a = store.saveManual({
    type: "project",
    name: "招聘管理系统",
    contribution: "使用Vue开发AI工具和JS页面，优化候选人筛选；𠀀字符测试",
  });
  const mail = skill("Mail");
  const json = skill("JSON");
  const unrelated = skill("AI");
  for (const query of [
    "招聘",
    "聘管",
    "候选人筛选",
    "𠀀",
    "vue开发",
    "ＡＩ",
    "JS",
    "人工智能 工具",
  ])
    expect(ids(query)).toContain(a.id);
  expect(ids("AI")).not.toContain(mail.id);
  expect(ids("JS")).not.toContain(json.id);
  expect(ids("AI Vue")).toEqual([a.id]);
  expect(ids("AI Vue")).not.toContain(unrelated.id);
  expect(ids("人选候")).toEqual([]);
});
it("keeps distinct technologies separate and does not manufacture phrases across fields", () => {
  const facts = ["C", "C++", "C#", "Java", "JavaScript", "SQL", "SQLite"].map(skill);
  for (const fact of facts) {
    if (fact.content.type !== "skill") throw new Error("fixture");
    expect(ids(fact.content.name)).toEqual([fact.id]);
  }
  const boundary = store.saveManual({ type: "project", name: "招聘", contribution: "管理" });
  expect(ids("招聘管理")).not.toContain(boundary.id);
});
it("combines structured filters, known skill levels and exact normalized employer names", () => {
  const project = store.saveManual({ type: "project", name: "Vue 项目", contribution: "团队开发" });
  const legacy = skill("Vue");
  const modern = store.saveManual({
    type: "skill",
    formatVersion: 2,
    name: "Vue",
    level: "proficient",
  });
  const employment = store.saveManual({
    type: "employment",
    employer: "ＡＣＭＥ",
    role: "Vue 工程师",
  });
  expect(store.searchFacts({ query: "Vue", types: ["project"] }).items).toEqual([project]);
  expect(
    store.searchFacts({ query: "Vue", types: ["skill"], skillLevels: ["proficient"] }).items,
  ).toEqual([modern]);
  expect(store.searchFacts({ skillLevels: ["proficient"] }).items).not.toContainEqual(legacy);
  expect(store.searchFacts({ employer: " acme ", types: ["employment"] }).items).toEqual([
    employment,
  ]);
  expect(store.searchFacts({ employer: "acm" }).items).toEqual([]);
  expect(store.searchFacts({ types: ["project"], skillLevels: ["proficient"] }).total).toBe(0);
});
it("indexes modern nested fields across all six content types, without IDs or hidden metadata", () => {
  const facts = [
    store.saveManual({
      type: "personal",
      formatVersion: 2,
      field: "targetRole",
      value: "研发经理",
    }),
    store.saveManual({
      type: "employment",
      formatVersion: 2,
      employer: "公司",
      industry: "制造业",
      department: "研发部",
      internship: true,
      period: { start: "2023-01", current: true },
      responsibilities: [{ id: "private_record_id", text: "接口开发" }],
      achievements: [{ id: "team_id", text: "团队优化延迟", attribution: "team" }],
    }),
    store.saveManual({
      type: "project",
      formatVersion: 2,
      name: "后台",
      descriptions: [{ id: "private_description", text: "开发队列" }],
      achievements: [{ id: "private_result", text: "团队节约成本", attribution: "team" }],
    }),
    store.saveManual({
      type: "education",
      formatVersion: 2,
      name: "大学",
      degree: "本科",
      major: "软件工程",
      fullTime: true,
      experiences: [{ id: "school_record", text: "编译原理研究" }],
    }),
    store.saveManual({
      type: "certificate",
      formatVersion: 2,
      name: "系统架构设计师",
      awardedAt: "2024-05",
    }),
    skill("Rust"),
  ];
  for (const [index, query] of [
    [0, "研发经理"],
    [1, "接口开发"],
    [1, "制造业"],
    [1, "团队优化延迟"],
    [2, "队列"],
    [2, "团队节约成本"],
    [3, "软件工程"],
    [3, "编译原理"],
    [4, "架构设计师"],
    [5, "Rust"],
  ] as const)
    expect(store.searchFacts({ query }).items).toContainEqual(facts[index]);
  expect(ids("private_record_id")).toEqual([]);
  expect(ids("formatVersion")).toEqual([]);
  expect(store.searchFacts({ types: ["project"] }).items[0]?.content).toEqual(facts[2]!.content);
});
it("ignores drafts, raw sources, job JD, proposals and citation text until confirmed content exists", () => {
  const fact = skill("Docker");
  store.saveProfileDraft(emptyProfileDraft("project", { name: "UnconfirmedRust" }), null);
  store.saveSource({
    id: "source-only",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text: "UnconfirmedKotlin",
  });
  store.createJob("JD", {
    text: "UnconfirmedScala",
    material: [{ kind: "text", text: "UnconfirmedScala", importMethod: "typed" }],
    transcriptions: [],
  });
  const source = store.saveSource({
    id: "context",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text: "Vue 以及尚未确认的 Haskell",
  });
  const confirmed = store.applyProfileChange({
    id: "vue",
    expectedRevision: null,
    status: "active",
    content: { type: "skill", name: "Vue", selfAssessment: "了解" },
    sources: [
      {
        source: { id: source.id, revision: 1 },
        start: 0,
        end: source.text.length,
        quote: source.text,
      },
    ],
  });
  for (const query of ["UnconfirmedRust", "UnconfirmedKotlin", "UnconfirmedScala", "Haskell"])
    expect(ids(query)).toEqual([]);
  expect(store.searchFacts({ query: "Docker", types: ["project"] }).total).toBe(0);
  expect(store.searchFacts({ query: "Docker" }).items).toEqual([fact]);
  expect(store.searchFacts({ query: "Vue" }).items).toEqual([confirmed]);
});
it("synchronizes edits, archive and restoration with the latest committed revision across connections", () => {
  const fact = skill("JS");
  const other = new ProfileStore(path);
  try {
    const updated = other.saveManual({ type: "skill", name: "Rust", selfAssessment: "了解" }, fact);
    expect(ids("JS")).toEqual([]);
    expect(ids("Rust")).toEqual([fact.id]);
    expect(store.searchFacts({ query: "Rust" }).items).toEqual([updated]);
    const archived = archive(updated);
    expect(ids("Rust")).toEqual([]);
    const restored = other.applyProfileChange({
      id: fact.id,
      expectedRevision: archived.revision,
      content: fact.content,
      sources: fact.sources,
      status: "active",
    });
    expect(store.searchFacts({ query: "JavaScript" }).items).toEqual([restored]);
    expect(store.getFact(fact.id, 1)).toEqual(fact);
    store.close();
    store = new ProfileStore(path);
    expect(store.searchFacts({ query: "JS" }).items).toEqual([restored]);
  } finally {
    other.close();
  }
});
it("does not remove a confirmed fact from search when an incomplete editing draft is saved", () => {
  const fact = skill("JS");
  const draft = {
    ...emptyProfileDraft("skill", { name: "UnconfirmedRust" }),
    id: fact.id,
    target: { id: fact.id, revision: fact.revision },
  };
  store.saveProfileDraft(draft, null);
  expect(ids("JavaScript")).toEqual([fact.id]);
  expect(ids("UnconfirmedRust")).toEqual([]);
});
it("keeps index writes inside the same transaction as fact edits and archives", () => {
  const fact = skill("Vue");
  const db = new DatabaseSync(store.filename);
  try {
    const count = db.prepare("SELECT count(*) AS n FROM source_revisions").get()?.n;
    db.exec(
      "CREATE TRIGGER fail_index BEFORE INSERT ON profile_search_documents BEGIN SELECT RAISE(ABORT, 'index write failed'); END",
    );
    expect(() =>
      store.saveManual({ type: "skill", name: "React", selfAssessment: "了解" }, fact),
    ).toThrow("index write failed");
    expect(store.getFact(fact.id)).toEqual(fact);
    expect(ids("Vue")).toEqual([fact.id]);
    expect(ids("React")).toEqual([]);
    expect(db.prepare("SELECT count(*) AS n FROM source_revisions").get()?.n).toBe(count);
    db.exec(
      "DROP TRIGGER fail_index; CREATE TRIGGER fail_delete BEFORE DELETE ON profile_search_documents BEGIN SELECT RAISE(ABORT, 'index delete failed'); END",
    );
    expect(() => archive(fact)).toThrow("index delete failed");
    expect(ids("Vue")).toEqual([fact.id]);
    expect(store.getFact(fact.id)?.status).toBe("active");
  } finally {
    db.close();
  }
});
it("publishes AI proposals only after the confirmation transaction, and rolls them back with a failed receipt", () => {
  const source = store.saveSource({
    id: "proposal-source",
    revision: 1,
    kind: "source",
    origin: { kind: "user-statement" },
    text: "熟悉 JavaScript",
  });
  const inputs = [{ kind: "source" as const, id: source.id, revision: 1 }];
  const review = prepareReview(
    {
      kind: "profile-plan",
      text: "请核对",
      questions: [],
      changes: [
        {
          id: "js",
          target: "profile",
          before: "",
          reason: "本人自述",
          support: "supported",
          change: {
            type: "create",
            targetId: "js",
            after: { type: "skill", name: "JavaScript", selfAssessment: "熟悉" },
            sources: [
              {
                source: { id: source.id, revision: 1 },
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
      facts: [],
      sources: [source],
      inputs,
      taskId: "task",
      attemptId: "attempt",
      target: "profile",
    },
  );
  let panel = reviewInteraction(review);
  const question = panel.plan.questions[0]!;
  if (question.kind !== "change") throw new Error("fixture");
  panel = visitQuestion(
    answerQuestion(panel, question.id, {
      kind: "change",
      decision: "accept",
      text: question.after,
    }),
    panel.plan.questions.length,
  );
  const session = store.saveSession({
    ...store.openGeneralSession(),
    profileReview: review,
    interaction: panel,
  });
  expect(ids("JS")).toEqual([]);
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail_receipt BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'receipt failed'); END",
    );
    expect(() => store.submitProfileReview(session, 1)).toThrow("receipt failed");
    expect(ids("JS")).toEqual([]);
    db.exec("DROP TRIGGER fail_receipt");
    const saved = store.submitProfileReview(session, 1);
    expect(store.searchFacts({ query: "JS" }).items).toEqual(saved.facts);
    store.submitProfileReview(session, 1);
    expect(store.searchFacts({ query: "JS" }).total).toBe(1);
  } finally {
    db.close();
  }
});
it("rebuilds only derived data, gives stable pagination and supports missing or outdated index recovery", () => {
  const facts = [skill("AI"), skill("JS"), skill("Python")];
  archive(facts[2]!);
  const before = store.searchFacts();
  const originals = store.listFacts();
  const db = new DatabaseSync(store.filename);
  try {
    db.exec("DELETE FROM profile_search_fts");
    expect(store.searchFacts().total).toBe(0);
    expect(store.rebuildProfileIndex()).toBe(2);
    expect(store.searchFacts()).toEqual(before);
    expect(store.listFacts()).toEqual(originals);
    const a = store.searchFacts({ limit: 1 });
    const b = store.searchFacts({ limit: 1, offset: 1 });
    expect([...a.items, ...b.items]).toEqual(before.items);
    expect(a.total).toBe(2);
    expect(store.searchFacts({ offset: 2 }).items).toEqual([]);
    db.exec("UPDATE profile_search_meta SET version = 0");
    store.close();
    store = new ProfileStore(path);
    expect(store.searchFacts()).toEqual(before);
    db.exec("DROP TABLE profile_search_fts");
    store.close();
    store = new ProfileStore(path);
    expect(store.searchFacts()).toEqual(before);
  } finally {
    db.close();
  }
});
it("migrates v9 using only latest active facts and rolls back a failed migration", () => {
  const fact = skill("JS");
  const archived = skill("Rust");
  archive(archived);
  store.close();
  const db = new DatabaseSync(join(path, "profile.sqlite3"));
  db.exec(
    "DROP TABLE profile_search_fts; DROP TABLE profile_search_documents; DROP TABLE profile_search_meta; PRAGMA user_version = 9",
  );
  db.exec("CREATE INDEX profile_search_types ON fact_revisions(id)");
  expect(() => new ProfileStore(path)).toThrow("初始化失败");
  expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(9);
  expect(
    db.prepare("SELECT name FROM sqlite_master WHERE name = 'profile_search_documents'").get(),
  ).toBeUndefined();
  db.exec("DROP INDEX profile_search_types");
  db.close();
  store = new ProfileStore(path);
  expect(store.searchFacts({ query: "JavaScript" }).items).toEqual([fact]);
  expect(ids("Rust")).toEqual([]);
  const version = new DatabaseSync(store.filename);
  try {
    expect(version.prepare("PRAGMA user_version").get()?.user_version).toBe(10);
  } finally {
    version.close();
  }
});
it("treats query syntax literally, validates boundaries and never turns punctuation into match-all", () => {
  skill("Vue");
  skill("React");
  skill("OR");
  for (const query of [
    "*",
    '"',
    "()",
    "👩‍💻",
    "Vue OR React",
    "Vue' ; DROP TABLE fact_revisions; --",
    "aliases:*",
    "Vue NOT React",
  ])
    expect(ids(query)).toEqual([]);
  expect(ids("OR")).toHaveLength(1);
  for (const input of [
    { query: "a".repeat(501) },
    { types: ["unknown"] },
    { limit: 0 },
    { limit: 101 },
    { offset: -1 },
    { skillLevels: ["expert"] },
    { employer: " " },
    { rawSql: "x" },
  ])
    expect(() => store.searchFacts(input)).toThrow();
  expect(store.searchFacts({ query: " " }).total).toBe(3);
});

it("searches short tokens in hyphenated and underscored prose without substring matches", () => {
  const fact = store.saveManual({
    type: "project",
    name: "AI-powered",
    contribution: "维护 JS_tools 与 TypeScript-based 页面",
  });
  for (const query of ["AI", "JS", "TypeScript", "AI-powered"])
    expect(ids(query)).toEqual([fact.id]);
  expect(ids("script")).toEqual([]);
});
it("keeps multi-record restore atomic when the second index update fails", () => {
  const first = skill("Vue");
  const second = skill("React");
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail_second BEFORE INSERT ON profile_search_documents WHEN new.id = '" +
        second.id +
        "' BEGIN SELECT RAISE(ABORT, 'second index failed'); END",
    );
    expect(() =>
      store.restoreProfileStates(
        [first, second].map((fact) => ({
          id: fact.id,
          expectedRevision: 1,
          expectedDraft: null,
          fact: {
            status: "active",
            content: { type: "skill", name: "Rust", selfAssessment: "了解" },
          },
        })),
      ),
    ).toThrow("second index failed");
    expect(ids("Vue")).toEqual([first.id]);
    expect(ids("React")).toEqual([second.id]);
    expect(ids("Rust")).toEqual([]);
    expect(store.getFact(first.id)?.revision).toBe(1);
    expect(store.getFact(second.id)?.revision).toBe(1);
  } finally {
    db.close();
  }
});
it("rebuilding preserves relevance order, fact history, sources, jobs, drafts and sessions", () => {
  const first = skill("JS");
  skill("JavaScript");
  const updated = store.saveManual(
    { type: "skill", name: "JS", selfAssessment: "了解语法" },
    first,
  );
  const job = store.createJob("目标岗位");
  const session = store.openJobSession(job.id);
  const draft = store.saveProfileDraft(emptyProfileDraft("project", { name: "未保存" }), null);
  const results = store.searchFacts({ query: "JavaScript" });
  store.rebuildProfileIndex();
  expect(store.searchFacts({ query: "JavaScript" })).toEqual(results);
  expect(store.getFact(first.id, 1)).toEqual(first);
  expect(store.getFact(first.id)).toEqual(updated);
  expect(store.getJob(job.id)).toEqual(job);
  expect(store.getSession(session.id)).toEqual(session);
  expect(store.listProfileDrafts()).toContainEqual(draft);
});
