import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { ConfirmedFactSchema, ProfileContentSchema, type ConfirmedFact } from "./contracts.ts";
import { SourceSchema, resolveCitation, type Source } from "../sources/contracts.ts";
import { describeContent, factTitle } from "./forms.ts";
import { newSession, restoreSession, SessionSchema, type Session } from "../sessions/contracts.ts";
import { AssetSchema, manageImage, readManagedImage, type Asset } from "../sources/assets.ts";
import type { Imported } from "../sources/import.ts";
import { ProviderConfigSchema, type ProviderConfig } from "../providers/settings.ts";
import { inputsAreCurrent, type InputSnapshot } from "../../domain/revisions.ts";
import { reviewInteraction, reviewedProposals } from "../proposals/review.ts";
import { confirmProposal, rejectProposal } from "../proposals/lifecycle.ts";
import { confirmInteraction, abandonInteraction, type Interaction } from "../interaction/plan.ts";
import type { Proposal } from "../proposals/contracts.ts";

const applicationId = 0x444a4f42;
const schemaVersion = 6;
type Table = "source_revisions" | "fact_revisions";
const RowSchema = z.object({ id: z.string(), revision: z.number(), payload: z.string() });

export function dataDirectory(explicit?: string): string {
  const configured = explicit ?? process.env.DAIJOB_DATA_DIR;
  if (configured !== undefined && !configured.trim()) throw new Error("数据目录不能为空");
  return resolve(configured ?? resolve(homedir(), ".daijob", "tui"));
}

/** Append-only revisions. All reads validate payloads and their stored identity. */
export class ProfileStore {
  readonly filename: string;
  private readonly db: DatabaseSync;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.filename = resolve(directory, "profile.sqlite3");
    this.db = new DatabaseSync(this.filename);
    try {
      this.db.exec("PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON;");
      this.transaction(() => {
        const version = this.db.prepare("PRAGMA user_version").get()?.user_version;
        const identity = this.db.prepare("PRAGMA application_id").get()?.application_id;
        const tables = this.db
          .prepare("SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
          .all();
        if (version === 0 && identity === 0 && tables.length === 0) {
          this.db.exec(`
            CREATE TABLE source_revisions (id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0), payload TEXT NOT NULL, PRIMARY KEY (id, revision));
            CREATE TABLE fact_revisions (id TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision > 0), payload TEXT NOT NULL, PRIMARY KEY (id, revision));
            PRAGMA application_id = ${applicationId}; PRAGMA user_version = 1;
          `);
        } else if (
          identity !== applicationId ||
          ![1, 2, 3, 4, 5, schemaVersion].includes(Number(version))
        ) {
          throw new Error("数据库不属于 DAIJOB 或 schema 版本不兼容；原有数据未修改");
        }
        // Validate legacy data before committing schema changes; failures roll back everything.
        for (const row of this.db.prepare("SELECT * FROM source_revisions").all())
          this.decode(row, SourceSchema);
        for (const row of this.db.prepare("SELECT * FROM fact_revisions").all())
          this.validateFact(this.decode(row, ConfirmedFactSchema));
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 1) {
          this.db.exec(
            `CREATE TABLE sessions (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL); PRAGMA user_version = 2;`,
          );
        }
        const sessions = this.db
          .prepare("SELECT * FROM sessions")
          .all()
          .map((row) => this.decode(row, SessionSchema));
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 2) {
          this.db.exec(
            `CREATE TABLE assets (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL); PRAGMA user_version = 3;`,
          );
          for (const session of sessions)
            this.db
              .prepare("UPDATE sessions SET payload = ? WHERE id = ?")
              .run(JSON.stringify(session), session.id);
        }
        for (const row of this.db.prepare("SELECT * FROM assets").all())
          this.decode(row, AssetSchema);
        for (const row of this.db.prepare("SELECT * FROM source_revisions").all())
          this.validateSource(this.decode(row, SourceSchema));
        for (const session of sessions) this.validateMessageSources(session);
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 3) {
          this.db.exec(
            `CREATE TABLE provider_revisions (id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (id, revision)); PRAGMA user_version = 4;`,
          );
          for (const session of sessions)
            this.db
              .prepare("UPDATE sessions SET payload = ? WHERE id = ?")
              .run(JSON.stringify(session), session.id);
        }
        for (const row of this.db.prepare("SELECT * FROM provider_revisions").all())
          this.decode(row, ProviderConfigSchema);
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 4) {
          for (const session of sessions)
            this.db
              .prepare("UPDATE sessions SET payload = ? WHERE id = ?")
              .run(JSON.stringify(session), session.id);
          this.db.exec("PRAGMA user_version = 5");
        }
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 5) {
          for (const session of sessions) {
            if (session.profileReview && session.interaction?.plan.id === session.profileReview.id)
              session.interaction.plan.target = reviewInteraction(
                session.profileReview,
              ).plan.target;
            this.db
              .prepare("UPDATE sessions SET payload = ? WHERE id = ?")
              .run(JSON.stringify(session), session.id);
          }
          this.db.exec(`PRAGMA user_version = ${schemaVersion}`);
        }
      });
    } catch (cause) {
      this.db.close();
      throw new Error("资料数据库初始化失败（文件、版本或持久化数据无效）", { cause });
    }
  }

  close(): void {
    this.db.close();
  }
  getProvider(revision?: number): ProviderConfig | undefined {
    const row =
      revision === undefined
        ? this.db
            .prepare(
              "SELECT * FROM provider_revisions WHERE id = 'primary' ORDER BY revision DESC LIMIT 1",
            )
            .get()
        : this.db
            .prepare("SELECT * FROM provider_revisions WHERE id = 'primary' AND revision = ?")
            .get(revision);
    return row ? this.decode(row, ProviderConfigSchema) : undefined;
  }
  saveProvider(input: unknown, expectedRevision: number | null = null): ProviderConfig {
    const fields = ProviderConfigSchema.omit({ id: true, revision: true }).parse(input);
    return this.transaction(() => {
      const previous = this.getProvider();
      if ((previous?.revision ?? null) !== expectedRevision)
        throw new Error("模型配置已变更，请重新打开后纠正；本次未覆盖");
      const config = ProviderConfigSchema.parse({
        ...fields,
        id: "primary",
        revision: (previous?.revision ?? 0) + 1,
      });
      this.db
        .prepare("INSERT INTO provider_revisions VALUES (?, ?, ?)")
        .run(config.id, config.revision, JSON.stringify(config));
      return config;
    });
  }

  openGeneralSession(): Session {
    return this.transaction(() => {
      const row = this.db
        .prepare("SELECT * FROM sessions ORDER BY rowid")
        .all()
        .find((row) => this.decode(row, SessionSchema).workspace.kind === "general");
      if (!row) {
        const session = newSession();
        this.db
          .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
          .run(session.id, session.revision, JSON.stringify(session));
        return session;
      }
      const stored = this.decode(row, SessionSchema);
      const restored = restoreSession(stored);
      if (JSON.stringify(stored) === JSON.stringify(restored)) return stored;
      return this.writeSession(restored);
    });
  }

  getSession(id: string): Session | undefined {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    if (!row) return undefined;
    const session = this.decode(row, SessionSchema);
    this.validateMessageSources(session);
    return session;
  }

  saveSession(input: unknown): Session {
    const session = SessionSchema.parse(input);
    return this.transaction(() => this.writeSession(session));
  }

  /** Re-read all bases under the writer lock; facts and the consent receipt commit together. */
  submitProfileReview(
    input: unknown,
    expectedPlanRevision: number,
    decision: "confirm" | "reject" = "confirm",
  ): { session: Session; facts: ConfirmedFact[]; outcome: "applied" | "unchanged" } {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const review = stored?.profileReview;
      const panel = requested.interaction;
      if (
        !stored ||
        !review ||
        !panel ||
        review.target !== "profile" ||
        requested.profileReview?.id !== review.id ||
        panel.plan.id !== review.id ||
        review.revision !== expectedPlanRevision ||
        panel.plan.revision !== review.revision
      )
        throw new Error("计划版本或更新对象已变化，请返回核对；整批未提交");
      if (review.submission) return { session: stored, facts: [], outcome: "unchanged" };
      if (
        stored.revision !== requested.revision ||
        JSON.stringify(requested.profileReview) !== JSON.stringify(review) ||
        stored.interaction?.status !== "pending" ||
        panel.status !== "pending" ||
        JSON.stringify(stored.interaction.plan) !== JSON.stringify(panel.plan) ||
        panel.plan.target.kind !== "profile" ||
        JSON.stringify(panel.plan.questions) !==
          JSON.stringify(reviewInteraction(review).plan.questions)
      )
        throw new Error("会话、计划或提案修订已变化，请重新打开核对；整批未提交");

      const facts: ConfirmedFact[] = [];
      let proposals: Proposal[];
      let interaction: Interaction;
      if (decision === "reject") {
        interaction = abandonInteraction(panel);
        proposals = review.proposals.map((proposal) => rejectProposal(proposal, proposal.revision));
      } else {
        if (panel.summaryRevision !== expectedPlanRevision)
          throw new Error("汇总版本已变化，请返回核对；整批未提交");
        const currentInputs = this.currentInputs(review.inputs);
        if (!inputsAreCurrent(review.inputs, currentInputs)) {
          const expired = review.proposals.find(
            (proposal) => !inputsAreCurrent(proposal.inputs, currentInputs),
          );
          throw new Error(
            `${expired ? `「${factTitle(expired.change.after)}」` : "计划"}的依据已过期；整批未提交，审阅选择已保留`,
          );
        }
        interaction = confirmInteraction(panel, expectedPlanRevision, currentInputs);
        if (interaction.status !== "completed") throw new Error(interaction.error);
        const retained = reviewedProposals(review, panel, currentInputs);
        // Check excluded targets too: a stale item blocks this entire plan.
        proposals = review.proposals.map((original) => {
          const proposal = retained.find((item) => item.id === original.id) ?? original;
          const change = proposal.change;
          const targetId = change.type === "create" ? change.targetId : change.target.id;
          const currentFact = this.getFact(targetId) ?? null;
          if (currentFact && currentFact.content.type !== change.after.type)
            throw new Error("目标资料类型已变化；整批未提交");
          const result = confirmProposal(proposal, original.revision, {
            currentFact,
            currentInputs: this.currentInputs(proposal.inputs),
            sources: change.sources.flatMap((citation) => {
              const source = this.getSource(citation.source.id, citation.source.revision);
              return source ? [source] : [];
            }),
          });
          if (result.outcome !== "apply")
            throw new Error(
              `「${factTitle(change.after)}」的目标或依据已过期或无效；整批未提交，审阅选择已保留`,
            );
          if (!retained.some((item) => item.id === original.id))
            return rejectProposal(original, original.revision);
          facts.push(result.fact);
          return result.proposal;
        });
        if (new Set(facts.map((fact) => fact.id)).size !== facts.length)
          throw new Error("计划包含重复资料目标；整批未提交");
      }
      for (const fact of facts) this.insert("fact_revisions", this.validateFact(fact));
      const session = this.writeSession(
        SessionSchema.parse({
          ...requested,
          interaction,
          profileReview: {
            ...review,
            submission: { status: decision === "confirm" ? "confirmed" : "rejected", proposals },
          },
        }),
      );
      return { session, facts, outcome: "applied" };
    });
  }

  private currentInputs(inputs: InputSnapshot): InputSnapshot {
    return inputs.flatMap((ref) => {
      const value =
        ref.kind === "source"
          ? this.getSource(ref.id)
          : ref.kind === "profile"
            ? this.getFact(ref.id)
            : undefined;
      return value ? [{ kind: ref.kind, id: value.id, revision: value.revision }] : [];
    });
  }

  private writeSession(session: Session): Session {
    this.validateMessageSources(session);
    const next = SessionSchema.parse({ ...session, revision: session.revision + 1 });
    const result = this.db
      .prepare("UPDATE sessions SET revision = ?, payload = ? WHERE id = ? AND revision = ?")
      .run(next.revision, JSON.stringify(next), session.id, session.revision);
    if (result.changes !== 1) throw new Error("会话已被其他进程修改；本次未覆盖，请重新打开");
    return next;
  }

  private validateMessageSources(session: Session): void {
    const messages = [
      ...session.messages,
      ...session.tasks.flatMap((value) => value.execution?.request.messages ?? []),
    ];
    for (const message of messages)
      for (const part of message.content) {
        if (part.kind === "image") {
          if (!this.getAsset(part.asset.id, part.asset.revision))
            throw new Error("消息附件引用无效");
        } else if (part.source && !this.getSource(part.source.id, part.source.revision))
          throw new Error("消息来源引用无效");
      }
    for (const part of session.extractionIntent?.content ?? []) {
      if (part.kind === "image" && !this.getAsset(part.asset.id, part.asset.revision))
        throw new Error("用途附件引用无效");
      if (
        part.kind === "text" &&
        part.source &&
        !this.getSource(part.source.id, part.source.revision)
      )
        throw new Error("用途文本引用无效");
    }
    for (const batch of session.extractions) {
      for (const source of batch.sources) {
        const stored = this.getSource(source.id, source.revision);
        if (!stored || JSON.stringify(stored) !== JSON.stringify(source))
          throw new Error("识别来源引用无效");
      }
      for (const candidate of batch.candidates)
        for (const citation of candidate.sources) {
          const source = this.getSource(citation.source.id, citation.source.revision);
          if (!source || resolveCitation(citation, source) === null)
            throw new Error("提取候选引用无效");
        }
    }
    for (const item of session.profileReview?.changes ?? []) {
      for (const citation of item.change.sources) {
        const source = this.getSource(citation.source.id, citation.source.revision);
        if (!source || resolveCitation(citation, source) === null)
          throw new Error("计划来源引用无效");
      }
    }
    for (const proposal of session.profileReview?.submission?.proposals ?? []) {
      if (proposal.state.status !== "confirmed") continue;
      const applied = this.getFact(proposal.state.applied.id, proposal.state.applied.revision);
      if (
        !applied ||
        JSON.stringify(applied.content) !== JSON.stringify(proposal.change.after) ||
        JSON.stringify(applied.sources) !== JSON.stringify(proposal.change.sources)
      )
        throw new Error("计划提交记录与已确认资料不一致");
    }
  }

  prepareImage(path: string): Asset {
    return manageImage(dirname(this.filename), path);
  }
  getAsset(id: string, revision = 1): Asset | undefined {
    const row = this.db
      .prepare("SELECT * FROM assets WHERE id = ? AND revision = ?")
      .get(id, revision);
    return row ? this.decode(row, AssetSchema) : undefined;
  }
  readImage(id: string): Buffer {
    const asset = this.getAsset(id);
    if (!asset) throw new Error("图片附件不存在");
    return readManagedImage(dirname(this.filename), asset);
  }
  saveImports(imports: Imported[]): void {
    const values = imports.map((value) =>
      value.kind === "text"
        ? { kind: "text" as const, source: SourceSchema.parse(value.source) }
        : { kind: "image" as const, asset: AssetSchema.parse(value.asset) },
    );
    this.transaction(() => {
      for (const value of values) {
        if (value.kind === "text") this.insert("source_revisions", value.source);
        else
          this.db
            .prepare("INSERT INTO assets VALUES (?, ?, ?)")
            .run(value.asset.id, value.asset.revision, JSON.stringify(value.asset));
      }
    });
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (cause) {
      this.db.exec("ROLLBACK");
      throw cause;
    }
  }

  private decode<T extends { id: string; revision: number }>(
    row: unknown,
    schema: z.ZodType<T>,
  ): T {
    try {
      const stored = RowSchema.parse(row);
      const value = schema.parse(JSON.parse(stored.payload) as unknown);
      if (stored.id !== value.id || stored.revision !== value.revision)
        throw new Error("修订身份不一致");
      return value;
    } catch (cause) {
      throw new Error("持久化数据无效；请检查资料数据库，未自动修复或覆盖", { cause });
    }
  }

  private read(table: Table, id: string, revision?: number): unknown {
    return revision === undefined
      ? this.db
          .prepare(`SELECT * FROM ${table} WHERE id = ? ORDER BY revision DESC LIMIT 1`)
          .get(id)
      : this.db.prepare(`SELECT * FROM ${table} WHERE id = ? AND revision = ?`).get(id, revision);
  }

  getSource(id: string, revision?: number): Source | undefined {
    const row = this.read("source_revisions", id, revision);
    return row ? this.decode(row, SourceSchema) : undefined;
  }
  private validateSource(source: Source): void {
    if (
      source.origin.kind === "image-transcription" &&
      !this.getAsset(source.origin.asset.id, source.origin.asset.revision)
    )
      throw new Error("识别文本的图片来源无效");
  }

  private validateFact(fact: ConfirmedFact): ConfirmedFact {
    for (const citation of fact.sources) {
      const source = this.getSource(citation.source.id, citation.source.revision);
      if (!source || resolveCitation(citation, source) === null)
        throw new Error("持久化资料的来源引用无效");
    }
    return fact;
  }

  getFact(id: string, revision?: number): ConfirmedFact | undefined {
    const row = this.read("fact_revisions", id, revision);
    return row ? this.validateFact(this.decode(row, ConfirmedFactSchema)) : undefined;
  }

  listFacts(): ConfirmedFact[] {
    return this.db
      .prepare(`SELECT f.* FROM fact_revisions f
      WHERE revision = (SELECT MAX(revision) FROM fact_revisions WHERE id = f.id) ORDER BY f.rowid`)
      .all()
      .map((row) => this.validateFact(this.decode(row, ConfirmedFactSchema)));
  }

  saveSource(input: unknown): Source {
    const source = SourceSchema.parse(input);
    return this.transaction(() => {
      this.validateSource(source);
      const previous = this.getSource(source.id);
      if (source.revision !== (previous?.revision ?? 0) + 1) throw new Error("来源修订冲突");
      this.insert("source_revisions", source);
      return source;
    });
  }
  /** Recognized text is evidence, never a confirmed personal fact. */
  saveExtractionSources(input: Source[]): void {
    const sources = input.map((source) => SourceSchema.parse(source));
    if (new Set(sources.map((source) => source.id)).size !== sources.length)
      throw new Error("识别来源重复");
    this.transaction(() => {
      for (const source of sources) {
        this.validateSource(source);
        const previous = this.getSource(source.id);
        if (previous) {
          if (JSON.stringify(previous) !== JSON.stringify(source))
            throw new Error("识别来源修订冲突");
        } else {
          if (source.revision !== 1) throw new Error("识别来源初始修订无效");
          this.insert("source_revisions", source);
        }
      }
    });
  }

  private insert(table: Table, value: Source | ConfirmedFact): void {
    this.db
      .prepare(`INSERT INTO ${table} (id, revision, payload) VALUES (?, ?, ?)`)
      .run(value.id, value.revision, JSON.stringify(value));
  }

  /** Explicit manual save: fact and user-statement evidence commit together. */
  saveManual(input: unknown, expected?: { id: string; revision: number }): ConfirmedFact {
    const content = ProfileContentSchema.parse(input);
    return this.transaction(() => {
      const previous = expected ? this.getFact(expected.id) : undefined;
      if (expected && (!previous || previous.revision !== expected.revision))
        throw new Error("资料已变更，请重新打开后编辑；本次未写入");
      if (previous && previous.content.type !== content.type)
        throw new Error("编辑不能改变资料类型");
      const text = describeContent(content);
      const source = SourceSchema.parse({
        id: randomUUID(),
        revision: 1,
        kind: "source",
        origin: { kind: "user-statement" },
        text,
      });
      const fact = ConfirmedFactSchema.parse({
        id: previous?.id ?? randomUUID(),
        revision: (previous?.revision ?? 0) + 1,
        kind: "confirmed-fact",
        status: "active",
        content,
        sources: [
          { source: { id: source.id, revision: 1 }, start: 0, end: text.length, quote: text },
        ],
      });
      this.insert("source_revisions", source);
      this.insert("fact_revisions", fact);
      return fact;
    });
  }
}
