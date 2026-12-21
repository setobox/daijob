import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { ProfileStore, dataDirectory } from "./store.ts";
import { contentFromFields } from "./forms.ts";
import { resolveCitation } from "../sources/contracts.ts";

const directories: string[] = [];
const stores: ProfileStore[] = [];
const skill = { type: "skill", name: "Docker", selfAssessment: "了解基础命令" };
function directory() {
  const path = mkdtempSync(join(tmpdir(), "daijob-store-"));
  directories.push(path);
  return path;
}
function open(path = directory()) {
  const store = new ProfileStore(path);
  stores.push(store);
  return store;
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe("SQLite profile persistence", () => {
  it("creates, reads, edits and reopens all four kinds without a Provider", () => {
    const path = directory();
    const first = new ProfileStore(path);
    const contents = [
      { type: "personal", field: "name", value: "小明👩‍💻" },
      { type: "employment", employer: "公司", role: "开发" },
      { type: "project", name: "工具", contribution: "本人编写 CLI" },
      skill,
    ];
    const facts = contents.map((content) => first.saveManual(content));
    const initial = facts[3]!;
    const edited = first.saveManual({ ...skill, selfAssessment: "可以运行容器" }, initial);
    expect(edited.id).toBe(initial.id);
    expect(edited.revision).toBe(2);
    expect(first.getFact(initial.id, 1)).toEqual(initial);
    first.close();
    const second = open(path);
    expect(second.listFacts()).toHaveLength(4);
    expect(second.getFact(initial.id)).toEqual(edited);
    for (const fact of [...facts, edited]) {
      const citation = fact.sources[0]!;
      const source = second.getSource(citation.source.id, citation.source.revision)!;
      expect(source.origin.kind).toBe("user-statement");
      expect(resolveCitation(citation, source)).toBe(citation.quote);
    }
    expect(second.getFact(facts[2]!.id)?.content).not.toHaveProperty("role");
    expect(edited.content).not.toHaveProperty("contribution");
  });
  it("rejects stale edits from a second connection and preserves the winning revision", () => {
    const path = directory();
    const a = open(path);
    const b = open(path);
    const fact = a.saveManual(skill);
    b.saveManual({ ...skill, name: "TypeScript" }, fact);
    expect(() => a.saveManual(skill, fact)).toThrow("资料已变更");
    expect(a.getFact(fact.id)?.revision).toBe(2);
    expect(a.getFact(fact.id)?.content).toMatchObject({ name: "TypeScript" });
  });
  it("rolls back source and fact together on an injected write failure", () => {
    const store = open();
    const db = new DatabaseSync(store.filename);
    try {
      db.exec(
        "CREATE TRIGGER reject_fact BEFORE INSERT ON fact_revisions BEGIN SELECT RAISE(ABORT, 'test write failure'); END;",
      );
      expect(() => store.saveManual(skill)).toThrow("test write failure");
      expect(db.prepare("SELECT COUNT(*) AS count FROM source_revisions").get()?.count).toBe(0);
      expect(store.listFacts()).toEqual([]);
      db.exec("DROP TRIGGER reject_fact");
      expect(store.saveManual(skill).revision).toBe(1);
    } finally {
      db.close();
    }
  });
  it("retains immutable source revisions and rejects duplicate or skipped revisions", () => {
    const store = open();
    const source = {
      id: "s1",
      revision: 1,
      kind: "source",
      origin: { kind: "paste" },
      text: "旧原文",
    };
    store.saveSource(source);
    store.saveSource({ ...source, revision: 2, text: "新原文" });
    expect(store.getSource("s1", 1)?.text).toBe("旧原文");
    expect(store.getSource("s1")?.revision).toBe(2);
    expect(() => store.saveSource(source)).toThrow("来源修订冲突");
    expect(() => store.saveSource({ ...source, revision: 4 })).toThrow("来源修订冲突");
  });
  it.each(["invalid-json", "invalid-shape", "identity", "citation"])(
    "rejects invalid persisted data: %s",
    (corruption) => {
      const path = directory();
      const store = new ProfileStore(path);
      const fact = store.saveManual(skill);
      store.close();
      const db = new DatabaseSync(join(path, "profile.sqlite3"));
      try {
        const payload =
          corruption === "invalid-json"
            ? "{"
            : JSON.stringify(
                corruption === "invalid-shape"
                  ? {}
                  : corruption === "identity"
                    ? { ...fact, id: "wrong" }
                    : { ...fact, sources: [{ ...fact.sources[0], quote: "x" }] },
              );
        db.prepare("UPDATE fact_revisions SET payload = ?").run(payload);
      } finally {
        db.close();
      }
      expect(() => new ProfileStore(path)).toThrow("持久化数据无效");
    },
  );
  it("does not adopt or overwrite a foreign database or neighboring files", () => {
    const path = directory();
    const filename = join(path, "profile.sqlite3");
    writeFileSync(join(path, "personal.txt"), "保留");
    const db = new DatabaseSync(filename);
    db.exec("CREATE TABLE personal (value TEXT); INSERT INTO personal VALUES ('keep')");
    db.close();
    const before = readFileSync(filename);
    expect(() => new ProfileStore(path)).toThrow("初始化失败");
    expect(readFileSync(filename)).toEqual(before);
    expect(readFileSync(join(path, "personal.txt"), "utf8")).toBe("保留");
  });
  it("rejects future schema versions without downgrading", () => {
    const path = directory();
    const store = new ProfileStore(path);
    store.close();
    const db = new DatabaseSync(join(path, "profile.sqlite3"));
    db.exec("PRAGMA user_version = 999");
    db.close();
    expect(() => new ProfileStore(path)).toThrow("初始化失败");
  });
  it.each([false, true])(
    "migrates a v4 session atomically (invalid legacy payload: %s)",
    (invalid) => {
      const path = directory();
      const first = new ProfileStore(path);
      const fact = first.saveManual(skill);
      const session = first.openGeneralSession();
      first.close();
      const db = new DatabaseSync(join(path, "profile.sqlite3"));
      const legacy: Record<string, unknown> = { ...session };
      delete legacy.extractionIntent;
      delete legacy.extractions;
      delete legacy.profileReview;
      const payload = JSON.stringify({ ...legacy, history: invalid ? [""] : ["旧输入"] });
      db.prepare("UPDATE sessions SET payload = ? WHERE id = ?").run(payload, session.id);
      db.exec("DROP TABLE profile_drafts; DROP TABLE job_revisions; PRAGMA user_version = 4");
      try {
        if (invalid) {
          expect(() => new ProfileStore(path)).toThrow("初始化失败");
          expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(4);
          expect(
            db.prepare("SELECT payload FROM sessions WHERE id = ?").get(session.id)?.payload,
          ).toBe(payload);
        } else {
          const migrated = open(path);
          expect(migrated.getSession(session.id)).toMatchObject({
            history: ["旧输入"],
            extractionIntent: null,
            extractions: [],
            profileReview: null,
          });
          expect(migrated.getFact(fact.id)).toEqual(fact);
          expect(db.prepare("PRAGMA user_version").get()?.user_version).toBe(13);
          expect(
            JSON.parse(
              String(
                db.prepare("SELECT payload FROM sessions WHERE id = ?").get(session.id)?.payload,
              ),
            ),
          ).toHaveProperty("profileReview", null);
        }
      } finally {
        db.close();
      }
    },
  );
  it("validates input and omits unknown optional facts", () => {
    const store = open();
    expect(() => store.saveManual({ ...skill, contribution: "虚构部署" })).toThrow();
    expect(() => contentFromFields("project", { name: "招聘平台", contribution: " " })).toThrow(
      "本人贡献",
    );
    expect(
      contentFromFields("project", { name: "招聘平台", contribution: "编写代码", role: " " }),
    ).toEqual({ type: "project", name: "招聘平台", contribution: "编写代码" });
    expect(store.listFacts()).toEqual([]);
    expect(() => dataDirectory(" ")).toThrow("不能为空");
  });
});
