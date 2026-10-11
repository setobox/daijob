import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { z } from "zod";
import { RevisionRefSchema } from "../../domain/revisions.ts";
import type { ConfirmedFact } from "../profile/contracts.ts";
import {
  indexText,
  matchExpression,
  normalizeSearch,
  searchIndexVersion,
  type ProfileSearch,
} from "./search.ts";

/** A disposable projection. The owning store supplies validated facts and transaction boundaries. */
export class ProfileSearchIndex {
  constructor(private readonly db: DatabaseSync) {}

  ensure(facts: () => ConfirmedFact[]): void {
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('profile_search_documents', 'profile_search_fts', 'profile_search_meta')",
      )
      .all();
    if (
      tables.length !== 3 ||
      this.db.prepare("SELECT version FROM profile_search_meta WHERE id = 1").get()?.version !==
        searchIndexVersion
    )
      this.rebuild(facts());
  }
  rebuild(facts: ConfirmedFact[]): number {
    this.db.exec(`
      DROP TABLE IF EXISTS profile_search_fts;
      DROP TABLE IF EXISTS profile_search_documents;
      DROP TABLE IF EXISTS profile_search_meta;
      CREATE TABLE profile_search_documents (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, type TEXT NOT NULL, skill_level TEXT, employer TEXT);
      CREATE INDEX profile_search_types ON profile_search_documents(type, skill_level, employer);
      CREATE VIRTUAL TABLE profile_search_fts USING fts5(body, aliases, tokenize='unicode61');
      CREATE TABLE profile_search_meta (id INTEGER PRIMARY KEY CHECK(id = 1), version INTEGER NOT NULL);
    `);
    this.db.prepare("INSERT INTO profile_search_meta VALUES (1, ?)").run(searchIndexVersion);
    for (const fact of facts) this.write(fact);
    return facts.filter((fact) => fact.status === "active").length;
  }
  write(fact: ConfirmedFact): void {
    this.db
      .prepare(
        "DELETE FROM profile_search_fts WHERE rowid IN (SELECT rowid FROM profile_search_documents WHERE id = ?)",
      )
      .run(fact.id);
    this.db.prepare("DELETE FROM profile_search_documents WHERE id = ?").run(fact.id);
    if (fact.status !== "active") return;
    const content = fact.content;
    const inserted = this.db
      .prepare(
        "INSERT INTO profile_search_documents (id, revision, type, skill_level, employer) VALUES (?, ?, ?, ?, ?)",
      )
      .run(
        fact.id,
        fact.revision,
        content.type,
        content.type === "skill" && "level" in content ? (content.level ?? null) : null,
        content.type === "employment" ? normalizeSearch(content.employer) : null,
      );
    const text = indexText(content);
    this.db
      .prepare("INSERT INTO profile_search_fts (rowid, body, aliases) VALUES (?, ?, ?)")
      .run(inserted.lastInsertRowid, text.body, text.aliases);
  }
  search(query: ProfileSearch): { refs: z.infer<typeof RevisionRefSchema>[]; total: number } {
    const match = matchExpression(query.query);
    if (query.query.trim() && !match) return { refs: [], total: 0 };
    const conditions: string[] = [];
    const values: SQLInputValue[] = [];
    if (match) {
      conditions.push("profile_search_fts MATCH ?");
      values.push(match);
    }
    for (const [column, options] of [
      ["type", query.types],
      ["skill_level", query.skillLevels],
    ] as const)
      if (options.length) {
        conditions.push(`d.${column} IN (${options.map(() => "?").join(",")})`);
        values.push(...options);
      }
    if (query.employer !== undefined) {
      conditions.push("d.employer = ?");
      values.push(normalizeSearch(query.employer));
    }
    const from = `FROM profile_search_documents d JOIN profile_search_fts ON profile_search_fts.rowid = d.rowid${conditions.length ? ` WHERE ${conditions.join(" AND ")}` : ""}`;
    const total = z
      .number()
      .int()
      .nonnegative()
      .parse(this.db.prepare(`SELECT count(*) AS total ${from}`).get(...values)?.total);
    const refs = this.db
      .prepare(
        `SELECT d.id, d.revision ${from} ORDER BY ${match ? "bm25(profile_search_fts), " : ""}d.id LIMIT ? OFFSET ?`,
      )
      .all(...values, query.limit, query.offset)
      .map((row) => RevisionRefSchema.parse(row));
    return { refs, total };
  }
}
