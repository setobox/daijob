import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { passageSchema, type RetrievedPassage } from "./contracts.js";
import type { WorkspaceStore } from "./ports.js";

import { DomainError } from "./domain.js";
export { DomainError, conflict, now, same } from "./domain.js";
const rowSchema = z.object({ data: z.string() });
export class Store implements WorkspaceStore {
  readonly db: Database.Database;
  constructor(readonly path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL CHECK(json_valid(data)), PRIMARY KEY(kind,id));
      CREATE TRIGGER IF NOT EXISTS immutable_revisions BEFORE UPDATE ON records WHEN OLD.kind IN ('entry-revision','resume-revision','export','evaluation') BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
      CREATE TRIGGER IF NOT EXISTS keep_revisions BEFORE DELETE ON records WHEN OLD.kind IN ('entry-revision','resume-revision','export','evaluation') BEGIN SELECT RAISE(ABORT,'Immutable record'); END;
      CREATE TABLE IF NOT EXISTS passages (id TEXT PRIMARY KEY, source_id TEXT NOT NULL, data TEXT NOT NULL);
      CREATE VIRTUAL TABLE IF NOT EXISTS passages_fts USING fts5(id UNINDEXED, text, tokenize='unicode61');
      CREATE TABLE IF NOT EXISTS vectors (passage_id TEXT PRIMARY KEY REFERENCES passages(id) ON DELETE CASCADE, signature TEXT NOT NULL, vector TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
  }
  transaction<T>(run: () => T): T {
    return this.db.transaction(run)();
  }
  get<S extends z.ZodType>(kind: string, id: string, schema: S): z.output<S> {
    const value = this.find(kind, id, schema);
    if (value === null) throw new DomainError("记录不存在。", 404);
    return value;
  }
  find<S extends z.ZodType>(kind: string, id: string, schema: S): z.output<S> | null {
    const row = this.db.prepare("SELECT data FROM records WHERE kind=? AND id=?").get(kind, id);
    return row ? schema.parse(JSON.parse(rowSchema.parse(row).data)) : null;
  }
  list<S extends z.ZodType>(kind: string, schema: S): z.output<S>[] {
    return this.db
      .prepare("SELECT data FROM records WHERE kind=? ORDER BY rowid DESC")
      .all(kind)
      .map((row) => schema.parse(JSON.parse(rowSchema.parse(row).data)));
  }
  put(kind: string, id: string, data: unknown) {
    this.db
      .prepare(
        "INSERT INTO records(kind,id,data) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data",
      )
      .run(kind, id, JSON.stringify(data));
  }
  remove(kind: string, id: string) {
    this.db.prepare("DELETE FROM records WHERE kind=? AND id=?").run(kind, id);
  }
  replacePassages(sourceId: string, passages: RetrievedPassage[]) {
    this.db
      .prepare("DELETE FROM passages_fts WHERE id IN (SELECT id FROM passages WHERE source_id=?)")
      .run(sourceId);
    this.db.prepare("DELETE FROM passages WHERE source_id=?").run(sourceId);
    for (const passage of passages) {
      this.db
        .prepare("INSERT INTO passages(id,source_id,data) VALUES(?,?,?)")
        .run(passage.id, sourceId, JSON.stringify(passage));
      const words = [...new Intl.Segmenter("zh", { granularity: "word" }).segment(passage.text)]
        .filter((x) => x.isWordLike)
        .map((x) => x.segment.toLowerCase());
      for (const m of passage.text.matchAll(/[\u3400-\u9fff]+/gu))
        for (let i = 0; i < m[0].length - 1; i++) words.push(m[0].slice(i, i + 2));
      this.db
        .prepare("INSERT INTO passages_fts(id,text) VALUES(?,?)")
        .run(passage.id, words.join(" "));
    }
  }
  passages(): RetrievedPassage[] {
    return this.db
      .prepare("SELECT data FROM passages ORDER BY id")
      .all()
      .map((row) => passageSchema.parse(JSON.parse(rowSchema.parse(row).data)));
  }
  keywordIds(terms: string[]) {
    if (!terms.length) return [];
    return z
      .array(z.object({ id: z.string() }))
      .parse(
        this.db
          .prepare("SELECT id FROM passages_fts WHERE passages_fts MATCH ? ORDER BY rank LIMIT 20")
          .all(terms.map((t) => `"${t.replaceAll('"', '""')}"`).join(" OR ")),
      )
      .map((r) => r.id);
  }
  vectors(signature: string) {
    return new Map(
      z
        .array(z.object({ passage_id: z.string(), vector: z.string() }))
        .parse(
          this.db.prepare("SELECT passage_id,vector FROM vectors WHERE signature=?").all(signature),
        )
        .map((r) => [r.passage_id, z.array(z.number()).parse(JSON.parse(r.vector))]),
    );
  }
  saveVectors(signature: string, passages: RetrievedPassage[], vectors: number[][]) {
    this.transaction(() =>
      passages.forEach((p, index) => {
        if (this.db.prepare("SELECT 1 FROM passages WHERE id=?").get(p.id) && vectors[index])
          this.db
            .prepare(
              "INSERT INTO vectors(passage_id,signature,vector) VALUES(?,?,?) ON CONFLICT(passage_id) DO UPDATE SET signature=excluded.signature,vector=excluded.vector",
            )
            .run(p.id, signature, JSON.stringify(vectors[index]));
      }),
    );
  }
  close() {
    this.db.close();
  }
}
