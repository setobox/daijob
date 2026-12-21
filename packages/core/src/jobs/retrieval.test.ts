import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { answerQuestion, visitQuestion } from "../interaction/plan.ts";
import { emptyProfileDraft } from "../profile/document.ts";
import { prepareRequirements, requirementsInteraction, type Requirement } from "./requirements.ts";
import { buildRetrievalReport, requirementTerms } from "./retrieval.ts";
import type { Job } from "./contracts.ts";

let directory: string;
let store: ProfileStore;
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "daijob-retrieval-"));
  store = new ProfileStore(directory);
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
function confirmed(texts: string[], existing?: Job, inferred = false, documentIndex = 0) {
  const text = texts.join("；");
  const job =
    existing ??
    store.createJob("检索岗位", {
      text,
      material: [{ kind: "text", text, importMethod: "typed" }],
      transcriptions: [],
    });
  const docs = store.requirementDocuments(job);
  const items: Requirement[] = texts.map((text, i) => ({
    id: `r${i}`,
    text,
    category: "required",
    basis: inferred ? "inferred" : "explicit",
    reason: "用户核对",
    citations: [
      {
        document: docs[documentIndex]!.ref,
        start: docs[documentIndex]!.text.indexOf(text),
        end: docs[documentIndex]!.text.indexOf(text) + text.length,
        quote: text,
      },
    ],
  }));
  const review = prepareRequirements(job, docs, items, []);
  let panel = requirementsInteraction(review);
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, { kind: "change", decision: "accept", text: q.after });
  panel = visitQuestion(panel, panel.plan.questions.length);
  const session = store.saveSession({
    ...store.openJobSession(job.id),
    requirementsReview: review,
    interaction: panel,
  });
  store.submitRequirementsReview(session, review.revision);
  return store.getJob(job.id)!;
}
const skill = (name: string) =>
  store.saveManual({ type: "skill", name, selfAssessment: "了解基础" });
const resultIds = (job: Job) =>
  store.retrieveRequirements(job.id).items[0]!.hits.map((hit) => hit.fact.id);

it.each([
  ["熟悉 JS 项目经验", "JavaScript", "JSON"],
  ["AI", "人工智能", "Mail"],
  ["具备人工智能开发经验", "AI", "Mail"],
  ["人工智能", "AI", "Mail"],
  ["TS", "TypeScript", "SQL"],
  ["K8s", "Kubernetes", "Docker"],
  ["SQL", "SQL", "SQLite"],
  ["Java", "Java", "JavaScript"],
  ["C++", "C++", "C#"],
  ["招聘管理", "招聘管理系统", "招聘筛选"],
])("retrieval corpus: %s includes %s and excludes %s", (text, wanted, excluded) => {
  const a = skill(wanted);
  skill(excluded);
  const job = confirmed([text]);
  const report = store.retrieveRequirements(job.id);
  expect(resultIds(job)).toEqual([a.id]);
  expect(report.items[0]!.hits[0]!.fact).toEqual(a);
  expect(report.items[0]!.hits[0]!.reasons.join()).toContain("自评");
  expect(report.context).toContain(wanted);
  expect(store.getFact(a.id)).toEqual(a);
});
it("deduplicates terms and facts, ranks personal practice ahead of skills, and explains aliases", () => {
  const s = skill("JS");
  const p = store.saveManual({
    type: "project",
    name: "页面",
    contribution: "使用 JavaScript 和 Vue 实现页面",
  });
  const job = confirmed(["熟悉 JS 与 Vue 项目经验", "JS"]);
  const report = store.retrieveRequirements(job.id);
  expect(report.items[0]!.hits.map((h) => h.fact.id)).toEqual([p.id, s.id]);
  expect(report.items[0]!.hits[0]!.reasons).toContain("同义别名：js → javascript");
  const context = JSON.parse(report.context) as {
    evidence: { fact: { id: string }; requirementIds: string[] }[];
  };
  expect(context.evidence.filter((entry) => entry.fact.id === p.id)).toHaveLength(1);
  expect(context.evidence.find((entry) => entry.fact.id === p.id)?.requirementIds).toEqual([
    "r0",
    "r1",
  ]);
  expect(requirementTerms("JS JS 与 Vue 项目经验")).toEqual(["js", "vue"]);
  expect(store.retrieveRequirements(job.id)).toEqual(report);
});
it("keeps Docker self assessment and team outcome separate from personal deployment", () => {
  skill("Docker");
  store.saveManual({
    type: "project",
    name: "Docker 部署",
    contribution: "负责页面开发",
    teamOutcome: "团队完成 Docker 部署",
  });
  const job = confirmed(["Docker 部署经验"]);
  const item = store.retrieveRequirements(job.id).items[0]!;
  expect(item.gaps.join()).toContain("缺少个人实践依据");
  expect(item.gaps.join()).toContain("docker」尚无对应个人实践");
  expect(item.support.join()).toContain("相关确认片段");
  expect(item.unknowns.join()).toContain("不计算匹配分数");
});
it("does not bridge an unrelated deployment record into Docker practice", () => {
  skill("Docker");
  store.saveManual({
    type: "employment",
    employer: "甲",
    role: "开发",
    description: "负责部署静态网站",
  });
  const item = store.retrieveRequirements(confirmed(["Docker 部署经验"]).id).items[0]!;
  expect(item.gaps.join()).toContain("docker」尚无对应个人实践");
});
it("preserves negative evidence and inferred/quantified requirements as uncertain", () => {
  store.saveManual({ type: "project", name: "页面", contribution: "没有 Docker 部署经验" });
  const item = store.retrieveRequirements(
    confirmed(["至少 3 年 Docker 部署经验"], undefined, true).id,
  ).items[0]!;
  expect(item.hits).toHaveLength(1);
  expect(item.support).toEqual([]);
  expect(item.gaps.join()).toContain("缺少个人实践依据");
  expect(item.unknowns.join()).toContain("模型推断");
  expect(item.unknowns.join()).toContain("年限");
  expect(item.unknowns.join()).toContain("否定");
});
it("shows insufficient evidence and unsearchable requirements without matching every fact", () => {
  skill("Vue");
  const report = store.retrieveRequirements(confirmed(["Rust", "熟练", "👩‍💻"]).id);
  for (const item of report.items) {
    expect(item.hits).toEqual([]);
    expect(item.gaps.join()).toContain("资料不足");
  }
  expect(report.items[1]!.unknowns.join()).toContain("可靠检索词");
});
it("excludes raw text, draft, archived fact and JD-only words", () => {
  const archived = skill("Rust");
  store.applyProfileChange({
    id: archived.id,
    expectedRevision: archived.revision,
    content: archived.content,
    sources: archived.sources,
    status: "archived",
  });
  store.saveSource({
    id: "unconfirmed",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text: "Rust",
  });
  store.saveProfileDraft(emptyProfileDraft("skill", { name: "Rust" }), null);
  expect(resultIds(confirmed(["Rust"]))).toEqual([]);
});
it("rejects absent, unconfirmed and stale job requirements", () => {
  const a = store.createJob("未确认");
  expect(() => store.retrieveRequirements(a.id)).toThrow("确认");
  expect(() => store.retrieveRequirements("missing")).toThrow("确认");
  const b = confirmed(["Vue"]);
  store.saveJob(b.id, b.revision, { name: b.name, jd: { ...b.jd!, text: "React" } });
  expect(() => store.retrieveRequirements(b.id)).toThrow("过期");
});
it("tracks additions, edits and archive across connections, while historical fact sources still open", () => {
  const fact = skill("Vue");
  const job = confirmed(["Vue"]);
  const report = store.retrieveRequirements(job.id);
  expect(store.isRetrievalCurrent(report)).toBe(true);
  const other = new ProfileStore(directory);
  try {
    other.saveManual({ type: "skill", name: "React", selfAssessment: "了解" }, fact);
  } finally {
    other.close();
  }
  expect(store.isRetrievalCurrent(report)).toBe(false);
  expect(resultIds(job)).toEqual([]);
  expect(store.locateFactSource({ id: fact.id, revision: fact.revision }, 0).quote).toContain(
    "Vue",
  );
  const latest = store.retrieveRequirements(job.id);
  const next = skill("Vue");
  expect(store.isRetrievalCurrent(latest)).toBe(false);
  expect(resultIds(job)).toEqual([next.id]);
  store.applyProfileChange({
    id: next.id,
    expectedRevision: next.revision,
    content: next.content,
    sources: next.sources,
    status: "archived",
  });
  expect(resultIds(job)).toEqual([]);
});
it("reads original JD revision and UTF-16 excerpt after the job is edited", () => {
  const job = confirmed(["Vue👩‍💻"]);
  const location = store.locateRequirementSource({ id: job.id, revision: job.revision }, "r0", 0);
  expect(location.revision).toBe(1);
  expect(location.text.slice(location.start, location.end)).toBe("Vue👩‍💻");
  store.saveJob(job.id, job.revision, { name: job.name, jd: { ...job.jd!, text: "React" } });
  expect(store.locateRequirementSource({ id: job.id, revision: job.revision }, "r0", 0)).toEqual(
    location,
  );
  expect(() =>
    store.locateRequirementSource({ id: job.id, revision: job.revision }, "missing", 0),
  ).toThrow("不存在");
  expect(() => store.locateFactSource({ id: "missing", revision: 1 }, 0)).toThrow("不存在");
  expect(() =>
    store.locateRequirementSource({ id: job.id, revision: job.revision }, "r0", -1),
  ).toThrow();
});
it("resolves ordered image transcription revisions and detects changed source requirements", () => {
  const path = join(directory, "source.gif");
  writeFileSync(path, Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"));
  const asset = store.prepareImage(path);
  store.saveImports([{ kind: "image", asset }]);
  const source = store.saveSource({
    id: "image-source",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: asset.id, revision: 1 } },
    text: "第一段 Vue 第二段",
  });
  const fact = skill("Vue");
  const updated = store.applyProfileChange({
    id: fact.id,
    expectedRevision: fact.revision,
    content: fact.content,
    sources: [{ source: { id: source.id, revision: 1 }, start: 4, end: 7, quote: "Vue" }],
    status: "active",
  });
  expect(store.locateFactSource({ id: updated.id, revision: updated.revision }, 0).image).toEqual(
    asset,
  );
  expect(store.locateFactSource({ id: updated.id, revision: updated.revision }, 0).quote).toBe(
    "Vue",
  );
  const job = store.createJob("图片岗位", {
    text: "Vue",
    material: [{ kind: "image", asset: { id: asset.id, revision: 1 } }],
    transcriptions: [{ id: source.id, revision: 1 }],
  });
  const current = confirmed(["Vue"], job);
  expect(
    store.locateRequirementSource({ id: current.id, revision: current.revision }, "r0", 0).images,
  ).toEqual([asset]);
  const report = store.retrieveRequirements(current.id);
  store.saveSource({ ...source, revision: 2, text: "React" });
  expect(store.isRetrievalCurrent(report)).toBe(false);
  expect(() => store.retrieveRequirements(current.id)).toThrow("过期");
  expect(store.locateFactSource({ id: updated.id, revision: updated.revision }, 0).text).toBe(
    source.text,
  );
  expect(store.readImage(asset.id)).toEqual(
    Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"),
  );
});
it("budgets serialized UTF-8 bytes, preserves full sources and skips oversized facts fairly", () => {
  const huge = store.saveManual({
    type: "project",
    name: "Vue",
    contribution: "Vue" + "很长👩‍💻".repeat(1500),
  });
  const small = skill("Rust");
  const job = confirmed(["Vue", "Rust"]);
  const report = store.retrieveRequirements(job.id, { contextBytes: 1600 });
  expect(Buffer.byteLength(report.context)).toBeLessThanOrEqual(1600);
  expect(report.contextBytes).toBe(Buffer.byteLength(report.context));
  expect(report.omittedFacts).toBe(1);
  expect(report.context).not.toContain(huge.id);
  expect(report.context).toContain(small.id);
  expect(report.items[0]!.hits).toHaveLength(1);
  expect(JSON.parse(report.context).evidence[0].fact).toEqual(small);
  const empty = store.retrieveRequirements(job.id, { contextBytes: 512 });
  expect(empty.omittedFacts).toBe(2);
  expect(empty.items[1]!.gaps).toEqual([]);
  expect(() =>
    buildRetrievalReport(
      { id: "x".repeat(1000), revision: 1 },
      { id: "review", revision: 1 },
      [],
      512,
      [],
    ),
  ).toThrow("预算不足");
});
it("round-robins across requirements and reports display truncation distinctly from missing evidence", () => {
  skill("Vue");
  skill("Vue");
  skill("Rust");
  const job = confirmed(["Vue", "Rust"]);
  const report = store.retrieveRequirements(job.id, { perRequirement: 1 });
  expect(report.items[0]!.total).toBe(2);
  expect(report.items[0]!.hits).toHaveLength(1);
  expect(report.items[0]!.unknowns.join()).toContain("共 2 条");
  expect(
    JSON.parse(report.context).evidence.map(
      (entry: { requirementIds: string[] }) => entry.requirementIds,
    ),
  ).toEqual([["r0"], ["r1"]]);
});
it("validates limits, persists no analysis, and isolates jobs", () => {
  skill("Vue");
  const a = confirmed(["Vue"]);
  const b = confirmed(["Rust"]);
  const before = store.getSession(a.sessionId);
  for (const input of [
    { contextBytes: 0 },
    { perRequirement: 51 },
    { unknown: true },
    { contextBytes: 1.5 },
  ])
    expect(() => store.retrieveRequirements(a.id, input)).toThrow();
  expect(resultIds(a)).toHaveLength(1);
  expect(resultIds(b)).toEqual([]);
  expect(store.getSession(a.sessionId)).toEqual(before);
  expect(store.getJob(a.id)).toEqual(a);
  store.close();
  store = new ProfileStore(directory);
  expect(resultIds(a)).toHaveLength(1);
});
it("fetches all index pages before applying a result limit", () => {
  for (let i = 0; i < 102; i++) skill("Vue");
  const item = store.retrieveRequirements(confirmed(["Vue"]).id, { perRequirement: 50 }).items[0]!;
  expect(item.total).toBe(102);
  expect(item.hits).toHaveLength(50);
  expect(new Set(item.hits.map((hit) => hit.fact.id)).size).toBe(50);
}, 45_000);
it("preserves alternatives and never treats missing alternatives as formal failure", () => {
  skill("Vue");
  const item = store.retrieveRequirements(confirmed(["Vue 或 React"]).id).items[0]!;
  expect(item.unknowns.join()).toContain("不表示整项不符合");
});
it.each(["team", undefined, "personal"] as const)(
  "respects %s attribution on nested project descriptions",
  (attribution) => {
    store.saveManual({
      type: "project",
      formatVersion: 2,
      name: "平台",
      descriptions: [
        { id: "description", text: "Docker 部署", ...(attribution ? { attribution } : {}) },
      ],
    });
    const item = store.retrieveRequirements(confirmed(["Docker 部署经验"]).id).items[0]!;
    expect(item.hits).toHaveLength(1);
    expect(item.gaps.some((gap) => gap.includes("缺少个人实践依据"))).toBe(
      attribution !== "personal",
    );
  },
);
it("excludes team responsibilities and recognizes explicitly personal achievements", () => {
  store.saveManual({
    type: "employment",
    formatVersion: 2,
    employer: "甲",
    responsibilities: [{ id: "team", text: "Docker 部署", attribution: "team" }],
  });
  const job = confirmed(["Docker 部署经验"]);
  expect(store.retrieveRequirements(job.id).items[0]!.gaps.join()).toContain("缺少个人实践依据");
  const personal = store.saveManual({
    type: "project",
    formatVersion: 2,
    name: "交付",
    achievements: [{ id: "mine", text: "Docker 部署", attribution: "personal" }],
  });
  expect(store.retrieveRequirements(job.id).items[0]!.hits[0]!.fact).toEqual(personal);
  expect(store.retrieveRequirements(job.id).items[0]!.gaps).toEqual([]);
});
it("locates a requirement in the exact second transcription without confusing input image order", () => {
  const path = join(directory, "one.gif");
  writeFileSync(path, Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"));
  const first = store.prepareImage(path);
  const second = store.prepareImage(path);
  store.saveImports([
    { kind: "image", asset: first },
    { kind: "image", asset: second },
  ]);
  const firstSource = store.saveSource({
    id: "first-text",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: first.id, revision: 1 } },
    text: "React",
  });
  const source = store.saveSource({
    id: "second-text",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: second.id, revision: 1 } },
    text: "原文 Vue 要求",
  });
  const job = store.createJob("两图", {
    text: "Vue",
    material: [
      { kind: "image", asset: { id: first.id, revision: 1 } },
      { kind: "image", asset: { id: second.id, revision: 1 } },
    ],
    transcriptions: [
      { id: firstSource.id, revision: 1 },
      { id: source.id, revision: 1 },
    ],
  });
  const current = confirmed(["Vue"], job, false, 2);
  const location = store.locateRequirementSource(
    { id: current.id, revision: current.revision },
    "r0",
    0,
  );
  expect(location.image?.id).toBe(second.id);
  expect(location.start).toBe(3);
  expect(location.quote).toBe("Vue");
  const report = store.retrieveRequirements(current.id);
  expect(report.items[0]!.requirement.citations[0]!.document.id).toBe(source.id);
});
