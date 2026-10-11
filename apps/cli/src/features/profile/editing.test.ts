import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ProfileStore } from "./store.ts";
import { ProfileEditing } from "./editing.ts";
import {
  contentFromDraft,
  draftFromFact,
  emptyProfileDraft,
  describeModernContent,
  modernContentFromText,
} from "./document.ts";
import { contextFacts } from "../providers/settings.ts";
import { mergeImportContent } from "../proposals/imports.ts";
import { createInteraction, demoPlan } from "../interaction/plan.ts";

let path: string;
let store: ProfileStore;
let editing: ProfileEditing;
beforeEach(() => {
  vi.useFakeTimers();
  path = mkdtempSync(join(tmpdir(), "daijob-profile-v2-"));
  store = new ProfileStore(path);
  editing = new ProfileEditing(store);
});
afterEach(() => {
  editing.dispose();
  store.close();
  rmSync(path, { recursive: true, force: true });
  vi.useRealTimers();
});
const active = () => store.listFacts().filter((fact) => fact.status === "active");
it.each(["personal", "skill", "employment", "project", "education", "certificate"] as const)(
  "autosaves %s after 800ms, with no empty record written",
  (type) => {
    const id = editing.add(type, type === "skill" ? { level: "advanced" } : {});
    expect(editing.flush()).toBe(true);
    expect(store.listProfileDrafts()).toEqual([]);
    expect(active()).toEqual([]);
    editing.editFields(
      id,
      type === "personal"
        ? { value: "小明" }
        : type === "employment"
          ? { employer: "公司" }
          : { name: "名称" },
    );
    vi.advanceTimersByTime(799);
    expect(active()).toEqual([]);
    expect(editing.get(id)?.status).toBe("saving");
    vi.advanceTimersByTime(1);
    expect(active()).toHaveLength(1);
    expect(active()[0]?.content).toMatchObject({ type, formatVersion: 2 });
    expect(editing.get(id)?.status).toBe("saved");
  },
);
it("persists incomplete drafts across restart without replacing valid facts or entering context", () => {
  const id = editing.add("employment");
  editing.editFields(id, { role: "工程师", start: "2023.13" });
  expect(editing.flush()).toBe(true);
  expect(store.listProfileDrafts()).toHaveLength(1);
  expect(active()).toEqual([]);
  editing.dispose();
  editing = new ProfileEditing(store);
  expect(editing.get(id)?.draft.fields.role).toBe("工程师");
  editing.editFields(id, { employer: "公司", start: "2023.12" });
  editing.flush();
  const saved = active()[0]!;
  editing.editFields(id, { start: "2024.01", end: "2023.12" });
  editing.flush();
  const provider = store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "profile-without-contacts",
    capabilities: {
      streaming: "unknown",
      structuredOutput: "unknown",
      cancellation: "unknown",
      imageInput: "unknown",
    },
  });
  expect(store.getFact(id)).toEqual(saved);
  expect(contextFacts(provider, store.listFacts())).toEqual([
    { id: saved.id, revision: saved.revision, content: saved.content },
  ]);
});
it("coalesces typing, separates pause and field changes, undoes across records and clears redo on new edits", () => {
  const a = editing.personal("name");
  editing.editFields(a, { value: "小" });
  editing.editFields(a, { value: "小明" });
  editing.flush();
  const original = store.getFact(a)!;
  const b = editing.add("certificate");
  editing.editFields(b, { name: "CET-4" });
  editing.flush();
  editing.editFields(a, { value: "小红" });
  vi.advanceTimersByTime(800);
  expect(editing.undo()).toBe(a);
  expect(store.getFact(a)?.content).toEqual(original.content);
  expect(store.getFact(a)?.sources).toEqual(original.sources);
  expect(editing.undo()).toBe(b);
  expect(active().map((fact) => fact.id)).toEqual([a]);
  expect(editing.redo()).toBe(b);
  expect(active()).toHaveLength(2);
  editing.editFields(a, { value: "新名字" });
  editing.flush();
  expect(editing.canRedo).toBe(false);
});
it("recovers archived experience after restart and can undo the recovery", () => {
  const fact = store.saveManual({ type: "employment", employer: "公司", role: "开发" });
  editing.refresh();
  editing.remove(fact.id);
  editing.dispose();
  store.close();
  store = new ProfileStore(path);
  editing = new ProfileEditing(store);
  expect(editing.canUndo).toBe(false);
  expect(editing.recover(fact.id)).toBe(true);
  expect(store.getFact(fact.id)).toMatchObject({ status: "active", sources: fact.sources });
  editing.undo();
  expect(store.getFact(fact.id)?.status).toBe("archived");
});
it("does not write a revision when browsing or moving a cursor in a legacy field", () => {
  const fact = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "熟悉" });
  editing.refresh();
  editing.editFields(fact.id, { name: "Vue" });
  editing.flush();
  expect(store.getFact(fact.id)).toEqual(fact);
  expect(editing.canUndo).toBe(false);
});
it("continues editing the same personal record after clearing and pausing long enough to archive it", () => {
  const fact = store.saveManual({ type: "personal", field: "name", value: "姓名" });
  editing.refresh();
  editing.editFields(fact.id, { value: "" });
  vi.advanceTimersByTime(800);
  expect(store.getFact(fact.id)?.status).toBe("archived");
  editing.editFields(fact.id, { value: "重新填写" });
  vi.advanceTimersByTime(800);
  expect(store.getFact(fact.id)).toMatchObject({
    status: "active",
    content: { value: "重新填写" },
  });
});
it("adopts an externally revised fact explicitly without writing over it, preserving local edits for undo", () => {
  const fact = store.saveManual({ type: "personal", field: "name", value: "原姓名" });
  editing.refresh();
  editing.editFields(fact.id, { value: "本地姓名" });
  store.saveManual({ type: "personal", field: "name", value: "外部姓名" }, fact);
  expect(editing.flush()).toBe(false);
  const latest = store.getFact(fact.id)!;
  expect(editing.useLatest(fact.id)).toBe(true);
  expect(store.getFact(fact.id)).toEqual(latest);
  expect(store.listProfileDrafts()).toEqual([]);
  editing.undo();
  expect(editing.get(fact.id)?.draft.fields.value).toBe("本地姓名");
});
it("archives deletion and addition undo, retains all revisions and restores original sources", () => {
  const fact = store.saveManual({
    type: "project",
    name: "旧项目",
    contribution: "本人编码",
    teamOutcome: "团队上线",
  });
  editing.refresh();
  expect(editing.remove(fact.id)).toBe(true);
  expect(store.getFact(fact.id)?.status).toBe("archived");
  editing.undo();
  expect(store.getFact(fact.id)).toMatchObject({
    status: "active",
    content: fact.content,
    sources: fact.sources,
  });
  editing.redo();
  expect(store.getFact(fact.id)?.status).toBe("archived");
  expect(store.getFact(fact.id, 1)).toEqual(fact);
  const id = editing.add("education");
  editing.editFields(id, { name: "学校" });
  editing.flush();
  editing.undo();
  editing.undo();
  expect(store.getFact(id)?.status).toBe("archived");
  expect(editing.list().some((record) => record.draft.id === id)).toBe(false);
  editing.redo();
  editing.redo();
  expect(store.getFact(id)?.status).toBe("active");
});
it("restores numbered item edits, deletion and multiline text without storing blank placeholders", () => {
  const id = editing.add("project");
  editing.editFields(id, { name: "项目" });
  editing.flush();
  editing.editItems(id, "descriptions", [
    { id: "one", text: "第一行\n第二行" },
    { id: "blank", text: "" },
  ]);
  editing.flush();
  expect(store.getFact(id)?.content).toMatchObject({
    descriptions: [{ id: "one", text: "第一行\n第二行" }],
  });
  editing.editItems(id, "descriptions", []);
  editing.flush();
  editing.undo();
  expect(store.getFact(id)?.content).toMatchObject({
    descriptions: [{ id: "one", text: "第一行\n第二行" }],
  });
});
it("retains failed inputs and retries without a false success; undo rolls back fact and draft together", () => {
  const id = editing.add("education");
  editing.editFields(id, { name: "学校" });
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER reject_fact BEFORE INSERT ON fact_revisions BEGIN SELECT RAISE(ABORT, 'write failure'); END",
    );
    expect(editing.flush()).toBe(false);
    expect(editing.get(id)?.draft.fields.name).toBe("学校");
    expect(editing.get(id)?.status).toBe("error");
    expect(active()).toEqual([]);
    db.exec("DROP TRIGGER reject_fact");
    expect(editing.flush()).toBe(true);
    editing.editFields(id, { end: "wrong" });
    editing.flush();
    const before = store.getFact(id);
    const draft = store.listProfileDrafts();
    db.exec(
      "CREATE TRIGGER reject_draft BEFORE DELETE ON profile_drafts BEGIN SELECT RAISE(ABORT, 'draft failure'); END",
    );
    expect(editing.undo()).toBeUndefined();
    expect(store.getFact(id)).toEqual(before);
    expect(store.listProfileDrafts()).toEqual(draft);
    db.exec("DROP TRIGGER reject_draft");
    expect(editing.undo()).toBe(id);
    expect(store.listProfileDrafts()).toEqual([]);
  } finally {
    db.close();
  }
});
it("rejects external fact and draft conflicts, including recovered drafts based on an older revision", () => {
  const fact = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
  editing.refresh();
  editing.editFields(fact.id, { name: "本地名字" });
  editing.flush();
  const other = new ProfileStore(path);
  try {
    const latest = other.getFact(fact.id)!;
    other.saveManual({ type: "skill", name: "外部名字", selfAssessment: "新修订" }, latest);
    expect(editing.undo()).toBeUndefined();
    expect(editing.lastError).toContain("已变更");
    editing.editFields(fact.id, { name: "保留本地" });
    expect(editing.flush()).toBe(false);
    editing.dispose();
    editing = new ProfileEditing(store);
    editing.editFields(fact.id, { name: "重启后本地" });
    expect(editing.flush()).toBe(false);
    expect(store.getFact(fact.id)?.content).toMatchObject({ name: "外部名字" });
    const draft = store.listProfileDrafts()[0]!;
    other.saveProfileDraft(
      { ...draft, fields: { ...draft.fields, name: "另一草稿" } },
      draft.revision,
    );
    expect(editing.flush()).toBe(false);
    expect(editing.get(fact.id)?.draft.fields.name).toBe("重启后本地");
  } finally {
    other.close();
  }
});
it.each([
  { start: "2023.13" },
  { start: "2024.01", end: "2023.12" },
  { current: "yes", end: "2024.01" },
])("rejects invalid dates %j", (fields) => {
  expect(() =>
    contentFromDraft(emptyProfileDraft("employment", { employer: "公司", ...fields })),
  ).toThrow();
});
it("keeps unknown booleans, explicit current, legacy skill grade and project attribution", () => {
  const education = contentFromDraft(emptyProfileDraft("education", { name: "学校" }));
  expect(education).not.toHaveProperty("fullTime");
  const fact = store.saveManual({
    type: "project",
    name: "旧项目",
    contribution: "本人编码",
    teamOutcome: "团队上线",
  });
  const draft = draftFromFact(fact);
  const content = contentFromDraft(draft);
  expect(content).toMatchObject({
    descriptions: [{ attribution: "personal" }],
    achievements: [{ attribution: "team" }],
  });
  const skill = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "深入掌握" });
  expect(draftFromFact(skill).fields).not.toHaveProperty("level");
  expect(
    contentFromDraft(emptyProfileDraft("employment", { employer: "公司", start: "2023.12" })),
  ).toMatchObject({ period: { start: "2023-12" } });
});
it.each(["employment", "project", "education", "certificate", "skill", "personal"] as const)(
  "roundtrips versioned %s review text and merges ordered items",
  (type) => {
    const draft = emptyProfileDraft(
      type,
      type === "personal"
        ? { field: "targetRole", value: "前端" }
        : type === "employment"
          ? { employer: "公司" }
          : { name: "名称", ...(type === "skill" ? { level: "advanced" } : {}) },
    );
    if (type === "project")
      draft.items.descriptions = [{ id: "original", text: "多行\n说明", attribution: "personal" }];
    const content = contentFromDraft(draft);
    expect(modernContentFromText(content, describeModernContent(content))).toEqual(content);
    expect(mergeImportContent(content, content)).toEqual(content);
  },
);
it.each([false, true])(
  "upgrades schema 7 transactionally with corruption=%s, preserving legacy plans and source history",
  (corrupt) => {
    const fact = store.saveManual({ type: "skill", name: "旧技能", selfAssessment: "熟悉" });
    const session = store.openGeneralSession();
    const pending = store.saveSession({ ...session, interaction: createInteraction(demoPlan()) });
    editing.dispose();
    store.close();
    const db = new DatabaseSync(join(path, "profile.sqlite3"));
    db.exec("DROP TABLE profile_drafts; PRAGMA user_version = 7");
    if (corrupt) db.exec("CREATE TABLE profile_drafts (wrong TEXT)");
    db.close();
    const before = readFileSync(join(path, "profile.sqlite3"));
    if (corrupt) {
      expect(() => new ProfileStore(path)).toThrow("初始化失败");
      expect(readFileSync(join(path, "profile.sqlite3"))).toEqual(before);
    } else {
      const upgraded = new ProfileStore(path);
      expect(upgraded.getFact(fact.id)).toEqual(fact);
      expect(upgraded.getSession(session.id)).toEqual(pending);
      expect(upgraded.listProfileDrafts()).toEqual([]);
      upgraded.close();
    }
    // Close is idempotent; reopen a valid store for shared cleanup.
    if (corrupt) {
      const repair = new DatabaseSync(join(path, "profile.sqlite3"));
      repair.exec("DROP TABLE profile_drafts");
      repair.close();
    }
    store = new ProfileStore(path);
    editing = new ProfileEditing(store);
  },
);
