import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { resolve, dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import {
  ConfirmedFactSchema,
  ProfileContentSchema,
  type ConfirmedFact,
  type ProfileContent,
} from "./contracts.ts";
import { SourceSchema, resolveCitation, type Source } from "../sources/contracts.ts";
import { describeContent, factTitle } from "./forms.ts";
import { newSession, restoreSession, SessionSchema, type Session } from "../sessions/contracts.ts";
import {
  AssetSchema,
  manageAttachment,
  manageImage,
  manageImageBytes,
  readManagedAttachment,
  readManagedImage,
  type Asset,
} from "../sources/assets.ts";
import type { Imported } from "../sources/import.ts";
import { ProviderConfigSchema, type ProviderConfig } from "../providers/settings.ts";
import { inputsAreCurrent, type InputSnapshot } from "../domain/revisions.ts";
import { reviewInteraction, reviewedProposals, extractionReview } from "../proposals/review.ts";
import { confirmProposal, rejectProposal } from "../proposals/lifecycle.ts";
import { confirmInteraction, abandonInteraction, type Interaction } from "../interaction/plan.ts";
import type { Proposal } from "../proposals/contracts.ts";
import { duplicateFacts } from "../proposals/imports.ts";
import { ExtractionBatchSchema, manualImportCandidate } from "../sources/extraction.ts";
import { MessageContentSchema } from "../sources/assets.ts";
import { ProfileDraftSchema, type ProfileDraft } from "./modern.ts";
import { JobSchema, JobEditSchema, type Job } from "../jobs/contracts.ts";
import type { Workspace } from "../domain/revisions.ts";
import { expireTask } from "../tasks/lifecycle.ts";
import { validateProfileDraft } from "./document.ts";

import {
  requirementsInteraction,
  reviewedRequirements,
  validateRequirements,
  type RequirementDocument,
} from "../jobs/requirements.ts";

import { ProfileSearchIndex } from "../profile-search/sqlite-index.ts";
import { ProfileSearchSchema, type ProfileSearchPage } from "../profile-search/search.ts";
import {
  RetrievalOptionsSchema,
  requirementTerms,
  matchRequirement,
  buildRetrievalReport,
  type RetrievalReport,
} from "../jobs/retrieval.ts";
import { RevisionRefSchema, type RevisionRef } from "../domain/revisions.ts";
import type { EvidenceLocation } from "../jobs/evidence.ts";
import {
  suggestionsInteraction,
  selectedSuggestions,
  prepareSuggestions,
  type SuggestionReview,
} from "../jobs/suggestions.ts";
import { followupInteraction, followupAnswers, refreshSuggestions } from "../jobs/followup.ts";
import {
  ResumeSchema,
  newResume,
  editResume,
  type Resume,
  type ResumeEdit,
  resumeInputs,
  materialOptions,
} from "../output-plans/resume.ts";
import { prepareApplication, applySuggestions } from "../output-plans/application.ts";
import { ApplicationSchema } from "../output-plans/application-contracts.ts";
import { parseInteraction } from "../sessions/contracts.ts";
import {
  prepareConfirmation,
  confirmResume,
  confirmationPanel,
  finalResumeText,
} from "../output-plans/confirmation.ts";

const applicationId = 0x444a4f42;
const schemaVersion = 13;
type Table = "source_revisions" | "fact_revisions" | "job_revisions";
export class ProfileRevisionConflict extends Error {
  readonly code = "REVISION_CONFLICT";

  constructor() {
    super("资料已变更，本次未覆盖；本地编辑仍保留");
  }
}
export type ProfileStateChange = {
  id: string;
  expectedRevision: number | null;
  expectedDraft: number | null;
  fact?: Pick<ConfirmedFact, "content" | "status"> & { sources?: ConfirmedFact["sources"] };
  draft?: ProfileDraft;
};
const RowSchema = z.object({ id: z.string(), revision: z.number(), payload: z.string() });

export function dataDirectory(explicit?: string): string {
  const configured = explicit ?? process.env.DAIJOB_HOME ?? process.env.DAIJOB_DATA_DIR;
  if (configured !== undefined && !configured.trim()) throw new Error("数据目录不能为空");
  if (configured !== undefined) return resolve(configured);
  const current = resolve(homedir(), ".daijob");
  const legacy = resolve(current, "tui");
  if (
    !existsSync(resolve(current, "profile.sqlite3")) &&
    existsSync(resolve(legacy, "profile.sqlite3"))
  ) {
    return legacy;
  }
  return current;
}

/** Append-only revisions. All reads validate payloads and their stored identity. */
export class ProfileStore {
  readonly filename: string;
  private readonly db: DatabaseSync;
  private readonly searchIndex: ProfileSearchIndex;

  constructor(directory: string) {
    mkdirSync(directory, { recursive: true });
    this.filename = resolve(directory, "profile.sqlite3");
    this.db = new DatabaseSync(this.filename);
    this.searchIndex = new ProfileSearchIndex(this.db);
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
          ![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, schemaVersion].includes(Number(version))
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
          this.db.exec("PRAGMA user_version = 6");
        }
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 6)
          this.db.exec("PRAGMA user_version = 7");
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 7)
          this.db.exec(
            `CREATE TABLE profile_drafts (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL); PRAGMA user_version = 8;`,
          );
        if (this.db.prepare("PRAGMA user_version").get()?.user_version === 8)
          this.db.exec(
            `CREATE TABLE job_revisions (id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (id, revision)); PRAGMA user_version = 9;`,
          );
        for (const row of this.db.prepare("SELECT * FROM job_revisions").all())
          this.validateJob(this.decode(row, JobSchema));
        for (const session of sessions) this.validateSessionWorkspace(session);
        for (const row of this.db.prepare("SELECT * FROM profile_drafts").all())
          this.validateDraftTarget(validateProfileDraft(this.decode(row, ProfileDraftSchema)));
        this.searchIndex.ensure(() => this.listFacts());
        if (Number(this.db.prepare("PRAGMA user_version").get()?.user_version) < 13)
          this.db.exec(
            "CREATE TABLE IF NOT EXISTS resumes (id TEXT PRIMARY KEY, revision INTEGER NOT NULL, payload TEXT NOT NULL)",
          );
        for (const row of this.db.prepare("SELECT * FROM resumes").all())
          this.validateResume(this.decode(row, ResumeSchema));
        // Older clients can keep reading and writing source revisions without recording metadata.
        this.db.exec(`CREATE TABLE IF NOT EXISTS source_recordings (
          id TEXT NOT NULL, revision INTEGER NOT NULL, recorded_at TEXT NOT NULL,
          PRIMARY KEY (id, revision),
          FOREIGN KEY (id, revision) REFERENCES source_revisions (id, revision)
        )`);
        this.db.exec(`PRAGMA user_version = ${schemaVersion}`);
      });
    } catch (cause) {
      this.db.close();
      throw new Error("资料数据库初始化失败（文件、版本或持久化数据无效）", { cause });
    }
  }

  close(): void {
    this.db.close();
  }
  listResumes(): Resume[] {
    return this.db
      .prepare("SELECT * FROM resumes ORDER BY rowid")
      .all()
      .map((row) => this.readResume(row));
  }
  getResume(id: string): Resume | undefined {
    const row = this.db.prepare("SELECT * FROM resumes WHERE id = ?").get(id);
    return row ? this.readResume(row) : undefined;
  }
  private readResume(row: unknown): Resume {
    const value = this.validateResume(this.decode(row, ResumeSchema));
    if (!inputsAreCurrent(value.plan.inputs, this.currentInputs(value.plan.inputs)))
      return { ...value, plan: { ...value.plan, state: { status: "expired" } } };
    return value;
  }
  private validateResume(value: Resume): Resume {
    if (value.plan.state.status === "confirmed") {
      const confirmation = value.confirmation;
      const answer = confirmation?.panel.progress["final-body"]?.answer;
      if (
        !confirmation ||
        confirmation.confirmedRevision !== value.plan.revision ||
        confirmation.panel.status !== "completed" ||
        answer?.kind !== "change" ||
        answer.decision === "exclude" ||
        answer.text !== finalResumeText(value) ||
        JSON.stringify(confirmation.panel.plan) !==
          JSON.stringify(
            confirmationPanel(
              { ...value, plan: { ...value.plan, revision: confirmation.basePlanRevision } },
              confirmation.id,
            ).plan,
          )
      )
        throw new Error("简历确认回执与最终正文不一致");
    }
    if (
      !inputsAreCurrent(
        resumeInputs(
          value.plan.workspace,
          value.materials,
          value.plan.inputs.find((r) => r.kind === "job")?.revision,
        ),
        value.plan.inputs,
      )
    )
      throw new Error("简历缺少事实或来源依赖修订");
    for (const material of [...value.materials, ...(value.undo?.materials ?? [])]) {
      if (
        JSON.stringify(this.getFact(material.fact.id, material.fact.revision)) !==
        JSON.stringify(material.fact)
      )
        throw new Error("简历事实快照无效");
    }
    for (const fact of value.application?.review.facts ?? []) {
      if (JSON.stringify(this.getFact(fact.id, fact.revision)) !== JSON.stringify(fact))
        throw new Error("建议事实快照无效");
    }
    if (value.plan.workspace.kind === "job" && !this.getJob(value.plan.workspace.jobId))
      throw new Error("简历所属岗位不存在");
    return value;
  }
  recheckResume(id: string, revision: number): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      const materials = resume.materials.map((m) => {
        const fact = this.getFact(m.fact.id);
        if (
          !fact ||
          fact.status !== "active" ||
          !materialOptions(fact).some((o) => o.part === m.part)
        )
          throw new Error("原事实已移除或归档，请先移除对应简历条目并重新选材");
        if (
          !inputsAreCurrent(
            fact.sources.map((s) => ({ kind: "source" as const, ...s.source })),
            this.currentInputs(fact.sources.map((s) => ({ kind: "source" as const, ...s.source }))),
          )
        )
          throw new Error("来源已变更，请先核对并更新对应个人资料");
        return { ...m, fact };
      });
      const nextRevision = resume.revision + 1;
      const inputs = resumeInputs(
        resume.plan.workspace,
        materials,
        resume.plan.workspace.kind === "job"
          ? this.getJob(resume.plan.workspace.jobId)!.revision
          : undefined,
      );
      const entries = resume.plan.entries.map((entry) => {
        const old = resume.materials.find((m) => m.entryId === entry.id)!;
        const material = materials.find((m) => m.entryId === entry.id)!;
        const original = materialOptions(old.fact).find((o) => o.part === old.part)!;
        const current = materialOptions(material.fact).find((o) => o.part === material.part)!;
        return {
          ...entry,
          text: !entry.locked && entry.text === original.text ? current.text : entry.text,
          facts: [{ id: material.fact.id, revision: material.fact.revision }],
        };
      });
      return this.writeResume({
        ...resume,
        revision: nextRevision,
        materials,
        application: null,
        confirmation: null,
        undo: null,
        plan: {
          ...resume.plan,
          revision: nextRevision,
          inputs,
          entries,
          state: { status: "draft" },
        },
      });
    });
  }
  prepareResumeConfirmation(id: string, revision: number): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      if (resume.plan.state.status === "expired")
        throw new Error("来源或岗位已变更，请先重新核对并刷新依据");
      if (
        resume.plan.state.status === "confirmed" &&
        resume.confirmation?.confirmedRevision === resume.plan.revision
      )
        return resume;
      if (
        resume.confirmation?.basePlanRevision === resume.plan.revision &&
        resume.confirmation.panel.status === "pending"
      )
        return resume;
      return this.writeResume({
        ...resume,
        revision: resume.revision + 1,
        confirmation: prepareConfirmation(resume),
      });
    });
  }
  saveResumeConfirmation(id: string, revision: number, input: unknown): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      const panel = parseInteraction(input);
      if (
        !resume.confirmation ||
        resume.confirmation.panel.status !== "pending" ||
        panel.status === "completed" ||
        JSON.stringify(panel.plan) !== JSON.stringify(resume.confirmation.panel.plan)
      )
        throw new Error("最终确认计划已变化");
      return this.writeResume({
        ...resume,
        revision: resume.revision + 1,
        confirmation: { ...resume.confirmation, panel },
      });
    });
  }
  confirmResume(id: string, revision: number, confirmationId: string): Resume {
    return this.transaction(() => {
      const stored = this.getResume(id);
      if (
        stored?.confirmation?.id === confirmationId &&
        stored.confirmation.confirmedRevision === stored.plan.revision &&
        stored.plan.state.status === "confirmed"
      )
        return stored;
      const resume = this.requireResume(id, revision);
      if (resume.confirmation?.id !== confirmationId) throw new Error("最终确认计划已变化");
      const current = this.currentInputs(resume.plan.inputs);
      current.push({ kind: "output-plan", id, revision: resume.plan.revision });
      return this.writeResume(confirmResume(resume, current));
    });
  }
  isResumeCurrent(id: string): boolean {
    const resume = this.getResume(id);
    return Boolean(
      resume &&
      resume.plan.state.status !== "expired" &&
      (!resume.application ||
        inputsAreCurrent(
          resume.application.review.inputs,
          this.currentInputs(resume.application.review.inputs),
        )),
    );
  }
  /** The filesystem's final, synchronous no-replace commit runs while revisions are locked. */
  withConfirmedResume(id: string, revision: number, operation: (resume: Resume) => string): string {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      if (
        resume.plan.state.status !== "confirmed" ||
        resume.confirmation?.confirmedRevision !== resume.plan.revision ||
        !inputsAreCurrent(resume.plan.inputs, this.currentInputs(resume.plan.inputs))
      )
        throw new Error("简历尚未确认或依据已变化，请重新核对全部正文后确认");
      return operation(resume);
    });
  }
  createResume(title: string, workspace: Workspace = { kind: "general" }): Resume {
    return this.transaction(() => {
      const job = workspace.kind === "job" ? this.getJob(workspace.jobId) : undefined;
      if (workspace.kind === "job" && !job) throw new Error("岗位不存在");
      return this.writeResume(newResume(title, workspace, job?.revision));
    });
  }
  editResume(id: string, revision: number, edit: ResumeEdit): Resume {
    return this.transaction(() => {
      const previous = this.getResume(id);
      if (!previous || previous.revision !== revision)
        throw new Error("简历已变更，请重新打开；本次未覆盖");
      if (
        edit.kind === "add" &&
        JSON.stringify(this.getFact(edit.fact.id)) !== JSON.stringify(edit.fact)
      )
        throw new Error("资料已变更，请重新选材");
      return this.writeResume(editResume(previous, edit));
    });
  }
  private writeResume(value: Resume): Resume {
    const checked = this.validateResume(ResumeSchema.parse(value));
    this.db
      .prepare(
        "INSERT INTO resumes VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, payload = excluded.payload",
      )
      .run(checked.id, checked.revision, JSON.stringify(checked));
    return checked;
  }
  prepareResumeApplication(id: string, revision: number): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      if (resume.application?.panel.status === "pending") return resume;
      if (resume.plan.workspace.kind !== "job")
        throw new Error("通用简历没有岗位建议，请选择岗位方案");
      const job = this.getJob(resume.plan.workspace.jobId)!;
      const review = this.getSession(job.sessionId)?.suggestionReview;
      if (!review || !inputsAreCurrent(review.inputs, this.currentInputs(review.inputs)))
        throw new Error("岗位建议缺失或已过期，请重新审阅");
      return this.writeResume({
        ...resume,
        revision: resume.revision + 1,
        application: prepareApplication(resume, review),
      });
    });
  }
  saveResumeApplication(id: string, revision: number, input: unknown): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      const panel = parseInteraction(input);
      if (
        !resume.application ||
        resume.application.panel.status !== "pending" ||
        JSON.stringify(panel.plan) !== JSON.stringify(resume.application.panel.plan) ||
        panel.status === "completed"
      )
        throw new Error("简历建议应用计划已变化");
      return this.writeResume({
        ...resume,
        revision: resume.revision + 1,
        application: ApplicationSchema.parse({ ...resume.application, panel }),
      });
    });
  }
  applyResumeApplication(id: string, revision: number, applicationId: string): Resume {
    return this.transaction(() => {
      const stored = this.getResume(id);
      if (stored?.application?.id === applicationId && stored.application.appliedRevision)
        return stored;
      const resume = this.requireResume(id, revision);
      const application = resume.application;
      if (!application || application.id !== applicationId) throw new Error("建议应用计划已变化");
      const workspace = resume.plan.workspace;
      const review =
        workspace.kind === "job"
          ? this.getSession(this.getJob(workspace.jobId)!.sessionId)?.suggestionReview
          : null;
      if (!review || JSON.stringify(review) !== JSON.stringify(application.review))
        throw new Error("岗位建议已变化，请重新准备应用计划");
      const current = this.currentInputs([...resume.plan.inputs, ...application.review.inputs]);
      current.push({ kind: "output-plan", id, revision: resume.plan.revision });
      return this.writeResume(applySuggestions(resume, application, current));
    });
  }
  undoResumeApplication(id: string, revision: number): Resume {
    return this.transaction(() => {
      const resume = this.requireResume(id, revision);
      if (!resume.undo || resume.plan.revision !== resume.undo.appliedRevision)
        throw new Error("这份简历已继续编辑，不能覆盖后续修改；请手动调整");
      const nextRevision = resume.revision + 1;
      return this.writeResume({
        ...resume,
        title: resume.undo.title,
        materials: resume.undo.materials,
        revision: nextRevision,
        plan: { ...resume.undo.plan, revision: nextRevision, state: { status: "draft" } },
        undo: null,
        application: null,
      });
    });
  }
  private requireResume(id: string, revision: number): Resume {
    const resume = this.getResume(id);
    if (!resume || resume.revision !== revision)
      throw new Error("简历已变更，请重新打开；本次未覆盖");
    return resume;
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

  listJobs(): Job[] {
    return this.db
      .prepare(
        "SELECT j.* FROM job_revisions j WHERE revision = (SELECT MAX(revision) FROM job_revisions WHERE id = j.id) ORDER BY rowid",
      )
      .all()
      .map((row) => {
        const job = this.decode(row, JobSchema);
        this.validateJob(job);
        return job;
      });
  }
  getJob(id: string, revision?: number): Job | undefined {
    const row = this.read("job_revisions", id, revision);
    if (!row) return undefined;
    const job = this.decode(row, JobSchema);
    this.validateJob(job);
    return job;
  }
  createJob(name: string, jd: Job["jd"] = null): Job {
    return this.transaction(() => {
      const id = randomUUID();
      const session = SessionSchema.parse({
        ...newSession(),
        workspace: { kind: "job", jobId: id },
      });
      const job = JobSchema.parse({
        id,
        revision: 1,
        kind: "job",
        sessionId: session.id,
        name: name.trim(),
        jd,
      });
      this.db
        .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
        .run(session.id, session.revision, JSON.stringify(session));
      this.validateJob(job);
      this.insert("job_revisions", job);
      return job;
    });
  }
  saveJob(id: string, expectedRevision: number, input: unknown): Job {
    const fields = JobEditSchema.parse(input);
    return this.transaction(() => {
      const previous = this.getJob(id);
      if (!previous || previous.revision !== expectedRevision)
        throw new Error("岗位已变更；草稿已保留，请重新核对后保存");
      if (JSON.stringify({ name: previous.name, jd: previous.jd }) === JSON.stringify(fields))
        return previous;
      const job = JobSchema.parse({
        ...previous,
        ...fields,
        revision: previous.revision + 1,
        requirements:
          previous.requirements && JSON.stringify(fields.jd) !== JSON.stringify(previous.jd)
            ? { ...previous.requirements, status: "stale" }
            : previous.requirements,
      });
      this.validateJob(job);
      this.insert("job_revisions", job);
      return job;
    });
  }
  requirementDocuments(job: Job): RequirementDocument[] {
    if (!job.jd) throw new Error("请先核对并保存 JD");
    const documents: RequirementDocument[] = [
      {
        ref: { kind: "job", id: job.id, revision: job.revision },
        label: "已核对 JD",
        text: job.jd.text,
      },
    ];
    for (const ref of [
      ...job.jd.transcriptions,
      ...job.jd.material.flatMap((part) =>
        part.kind === "text" && part.source ? [part.source] : [],
      ),
    ]) {
      if (documents.some((doc) => doc.ref.kind === "source" && doc.ref.id === ref.id)) continue;
      const source = this.getSource(ref.id, ref.revision);
      if (!source) throw new Error("岗位原始来源缺失");
      documents.push({
        ref: { kind: "source", ...ref },
        label: source.origin.kind === "image-transcription" ? "图片识别文本" : "原始文字",
        text: source.text,
      });
    }
    return documents;
  }
  submitRequirementsReview(
    input: unknown,
    revision: number,
    decision: "confirm" | "reject" = "confirm",
  ): Session {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const review = stored?.requirementsReview;
      const panel = requested.interaction;
      if (
        !stored ||
        !review ||
        !panel ||
        review.id !== requested.requirementsReview?.id ||
        review.revision !== revision ||
        panel.plan.id !== review.id ||
        panel.plan.revision !== revision
      )
        throw new Error("岗位要求计划版本已变化；整批未提交");
      if (review.submission) return stored;
      if (
        stored.revision !== requested.revision ||
        JSON.stringify(requested.requirementsReview) !== JSON.stringify(review) ||
        stored.interaction?.status !== "pending" ||
        panel.status !== "pending" ||
        JSON.stringify(stored.interaction.plan) !== JSON.stringify(panel.plan) ||
        JSON.stringify(panel.plan) !== JSON.stringify(requirementsInteraction(review).plan)
      )
        throw new Error("会话或岗位要求计划已变化；整批未提交");
      let interaction: Interaction;
      if (decision === "reject") interaction = abandonInteraction(panel);
      else {
        if (panel.index !== panel.plan.questions.length || panel.summaryRevision !== revision)
          throw new Error("请先核对最终汇总");
        if (!inputsAreCurrent(review.inputs, this.currentInputs(review.inputs)))
          throw new Error("JD 或来源已过期，请重新拆解；审阅选择已保留");
        const job = this.getJob(review.job.id);
        if (!job || job.sessionId !== stored.id || job.revision !== review.job.revision)
          throw new Error("岗位修订已变化");
        const items = reviewedRequirements(review, panel, this.requirementDocuments(job));
        interaction = confirmInteraction(panel, revision, review.inputs);
        const next = JobSchema.parse({
          ...job,
          revision: job.revision + 1,
          requirements: {
            review: { id: review.id, revision },
            job: review.job,
            inputs: review.inputs,
            status: "confirmed",
            items,
          },
        });
        this.validateJob(next);
        this.insert("job_revisions", next);
      }
      return this.writeSession(
        SessionSchema.parse({
          ...requested,
          interaction,
          requirementsReview: {
            ...review,
            submission: decision === "confirm" ? "confirmed" : "rejected",
          },
        }),
      );
    });
  }
  private validateSessionWorkspace(session: Session): void {
    if (session.workspace.kind !== "job") return;
    const job = this.getJob(session.workspace.jobId);
    if (!job || job.sessionId !== session.id) throw new Error("岗位与会话关联无效");
  }
  private validateJob(job: Job): void {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(job.sessionId);
    const session = row ? this.decode(row, SessionSchema) : undefined;
    if (session?.workspace.kind !== "job" || session.workspace.jobId !== job.id)
      throw new Error("岗位与会话关联无效");
    if (job.jd) this.validateJD(job.jd);
    if (job.requirements) {
      const bundle = job.requirements;
      const row = this.read("job_revisions", bundle.job.id, bundle.job.revision);
      const basis = row ? this.decode(row, JobSchema) : undefined;
      if (
        !basis ||
        basis.id !== job.id ||
        basis.revision >= job.revision ||
        (bundle.status === "confirmed" && JSON.stringify(basis.jd) !== JSON.stringify(job.jd))
      )
        throw new Error("已确认岗位要求的 JD 修订无效");
      const documents = this.requirementDocuments(basis);
      if (
        bundle.inputs.length !== documents.length ||
        !inputsAreCurrent(
          bundle.inputs,
          documents.map((doc) => doc.ref),
        )
      )
        throw new Error("已确认岗位要求的输入快照无效");
      validateRequirements(bundle.items, documents);
      if (
        bundle.inputs.some(
          (ref) => ref.kind === "source" && this.getSource(ref.id)?.revision !== ref.revision,
        )
      )
        bundle.status = "stale";
    }
  }
  private validateJD(jd: NonNullable<Job["jd"]>): void {
    const images = jd.material.flatMap((part) => (part.kind === "image" ? [part.asset] : []));
    for (const part of jd.material) {
      if (part.kind === "image") {
        if (!this.getAsset(part.asset.id, part.asset.revision)) throw new Error("JD 图片缺失");
      } else if (part.source) {
        const source = this.getSource(part.source.id, part.source.revision);
        if (!source || source.text !== part.text) throw new Error("JD 原文来源不一致");
      }
    }
    const recognized = jd.transcriptions.map((ref) => {
      const source = this.getSource(ref.id, ref.revision);
      if (!source || source.origin.kind !== "image-transcription")
        throw new Error("JD 识别来源无效");
      const asset = source.origin.asset;
      if (!images.some((image) => image.id === asset.id && image.revision === asset.revision))
        throw new Error("JD 识别来源属于其他图片");
      return asset.id;
    });
    if (
      new Set(recognized).size !== recognized.length ||
      images.some((image) => !recognized.includes(image.id))
    )
      throw new Error("请先核对全部图片识别结果");
  }

  openGeneralSession(): Session {
    return this.openSession({ kind: "general" });
  }
  openJobSession(jobId: string): Session {
    if (!this.getJob(jobId)) throw new Error("岗位不存在");
    return this.openSession({ kind: "job", jobId });
  }
  private openSession(workspace: Workspace): Session {
    const session = this.transaction(() => {
      const row = this.db
        .prepare("SELECT * FROM sessions ORDER BY rowid")
        .all()
        .find((row) => {
          const session = this.decode(row, SessionSchema);
          return (
            !session.resumeImport && JSON.stringify(session.workspace) === JSON.stringify(workspace)
          );
        });
      if (!row) {
        if (workspace.kind === "job") throw new Error("岗位会话缺失");
        const session = newSession();
        this.db
          .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
          .run(session.id, session.revision, JSON.stringify(session));
        return session;
      }
      const stored = this.decode(row, SessionSchema);
      this.validateMessageSources(stored);
      let base = stored;
      const recoveryPath = this.recoveryPath(stored);
      if (existsSync(recoveryPath)) {
        const recovery = SessionSchema.parse(
          JSON.parse(readFileSync(recoveryPath, "utf8")) as unknown,
        );
        this.validateMessageSources(recovery);
        if (recovery.id !== stored.id || recovery.revision > stored.revision)
          throw new Error("恢复草稿与当前会话修订冲突；恢复文件已保留，请核对其他进程");
        if (recovery.revision === stored.revision) base = recovery;
      }
      const restored = restoreSession(this.refreshJobInputs(base));
      if (
        restored.requirementsReview &&
        !restored.requirementsReview.submission &&
        restored.interaction?.plan.id === restored.requirementsReview.id &&
        !inputsAreCurrent(
          restored.requirementsReview.inputs,
          this.currentInputs(restored.requirementsReview.inputs),
        )
      )
        restored.interaction.error = "恢复的岗位要求依据已过期；答案与编辑已保留，请放弃后重新拆解";
      if (
        restored.profileReview &&
        !restored.profileReview.submission &&
        restored.interaction?.plan.id === restored.profileReview.id
      ) {
        if (
          !inputsAreCurrent(
            restored.profileReview.inputs,
            this.currentInputs(restored.profileReview.inputs),
          ) ||
          !this.importMatchesCurrent(restored.profileReview)
        )
          restored.interaction = {
            ...restored.interaction,
            error: "恢复计划的依据已过期；答案与编辑已保留，请重新整理或放弃计划",
          };
      }
      const result =
        JSON.stringify(stored) === JSON.stringify(restored) ? stored : this.writeSession(restored);
      return result;
    });
    this.clearRecovery(session);
    return session;
  }

  getSession(id: string): Session | undefined {
    const row = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(id);
    if (!row) return undefined;
    const session = this.decode(row, SessionSchema);
    this.validateMessageSources(session);
    return this.refreshJobInputs(session);
  }

  createResumeImport(id: string, imports: Imported[]): Session {
    const session = SessionSchema.parse({
      ...newSession(),
      id,
      resumeImport: {
        sources: imports.flatMap((item) =>
          item.kind === "text" ? [{ id: item.source.id, revision: item.source.revision }] : [],
        ),
      },
    });
    return this.transaction(() => {
      this.insertImports(imports);
      this.validateMessageSources(session);
      this.db
        .prepare("INSERT INTO sessions VALUES (?, ?, ?)")
        .run(id, session.revision, JSON.stringify(session));
      return session;
    });
  }

  saveSession(input: unknown): Session {
    const session = SessionSchema.parse(input);
    this.validateSessionWorkspace(session);
    try {
      const saved = this.transaction(() => this.writeSession(session));
      this.clearRecovery(session);
      return saved;
    } catch (cause) {
      // A separate atomic draft survives database write failures, without granting consent.
      this.validateMessageSources(session);
      const current = this.getSession(session.id);
      if (
        current?.revision !== session.revision ||
        JSON.stringify(current.workspace) !== JSON.stringify(session.workspace)
      )
        throw cause;
      this.saveRecovery(session);
      throw new Error("会话保存失败；待处理内容已保存到恢复文件，可重试或重启恢复", { cause });
    }
  }

  private recoveryPath(session: Session): string {
    return resolve(
      dirname(this.filename),
      session.workspace.kind === "general"
        ? "session-recovery.json"
        : `session-recovery-${encodeURIComponent(session.id)}.json`,
    );
  }
  private saveRecovery(session: Session): void {
    const path = `${this.recoveryPath(session)}.${randomUUID()}.tmp`;
    try {
      writeFileSync(path, JSON.stringify(session), { encoding: "utf8", mode: 0o600 });
      renameSync(path, this.recoveryPath(session));
    } finally {
      if (existsSync(path)) unlinkSync(path);
    }
  }
  private clearRecovery(session: Session): void {
    try {
      if (existsSync(this.recoveryPath(session))) unlinkSync(this.recoveryPath(session));
    } catch {
      /* An older draft is ignored on the next open. */
    }
  }

  /** Stages the user's transcription with original material; no confirmed fact is written. */
  stageManualImport(input: unknown, contentInput: unknown, materialInput: unknown): Session {
    const session = SessionSchema.parse(input);
    const content = ProfileContentSchema.parse(contentInput);
    const material = MessageContentSchema.parse(materialInput);
    if (session.interaction?.status === "pending") throw new Error("请先处理当前计划");
    const text = material
      .filter((part) => part.kind === "text")
      .map((part) => part.text)
      .join("\n");
    if (!text.trim()) throw new Error("手动整理请提供文字原文；图片请先补充本人核对的转录文字");
    return this.transaction(() => {
      const sources: Source[] = [];
      const savedMaterial = material.map((part) => {
        if (part.kind !== "text" || !part.text.trim()) return part;
        const source = part.source
          ? this.getSource(part.source.id, part.source.revision)
          : SourceSchema.parse({
              id: randomUUID(),
              revision: 1,
              kind: "source",
              origin: { kind: "user-statement" },
              text: part.text,
            });
        if (!source || source.text !== part.text) throw new Error("原文来源与输入不一致");
        if (!part.source) this.insert("source_revisions", source);
        sources.push(source);
        return { ...part, source: { id: source.id, revision: source.revision } };
      });
      const batch = ExtractionBatchSchema.parse({
        id: randomUUID(),
        revision: 1,
        taskId: `manual/${session.id}`,
        attemptId: randomUUID(),
        purpose: "本人手动整理个人资料",
        sources,
        questions: [],
        status: "unreviewed",
        candidates: [manualImportCandidate("manual-candidate", content, sources)],
      });
      const review = extractionReview(
        batch,
        sources.map((source) => ({ kind: "source", id: source.id, revision: source.revision })),
        this.listFacts(),
        sources,
        true,
      );
      return this.writeSession({
        ...session,
        extractions: [...session.extractions, batch],
        profileReview: review,
        interaction: reviewInteraction(review),
        messages: [
          ...session.messages,
          {
            id: batch.id,
            role: "user",
            text,
            content: savedMaterial,
            inputs: review.inputs,
            discussionId: null,
          },
        ],
      });
    });
  }

  /** Re-read all bases under the writer lock; facts and the consent receipt commit together. */
  submitProfileReview(
    input: unknown,
    expectedPlanRevision: number,
    decision: "confirm" | "reject" = "confirm",
  ): { session: Session; facts: ConfirmedFact[]; outcome: "applied" | "unchanged" } {
    const requested = SessionSchema.parse(input);
    if (requested.jobFollowup)
      return this.submitJobFollowup(requested, expectedPlanRevision, decision);
    return this.transaction(() =>
      this.submitProfileReviewTransaction(requested, expectedPlanRevision, decision),
    );
  }
  private submitProfileReviewTransaction(
    requested: Session,
    expectedPlanRevision: number,
    decision: "confirm" | "reject",
  ): { session: Session; facts: ConfirmedFact[]; outcome: "applied" | "unchanged" } {
    const stored = this.getSession(requested.id);
    const review = stored?.profileReview;
    const panel = requested.interaction;
    if (stored?.jobFollowup && !requested.jobFollowup)
      throw new Error("补充事实返回进度缺失；整批未提交");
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
      if (!this.importMatchesCurrent(review))
        throw new Error("重复资料集合已变化，计划已过期；整批未提交，选择已保留");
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
  }

  private currentInputs(inputs: InputSnapshot): InputSnapshot {
    return inputs.flatMap((ref) => {
      const value =
        ref.kind === "source"
          ? this.getSource(ref.id)
          : ref.kind === "profile"
            ? this.getFact(ref.id)
            : ref.kind === "job"
              ? this.getJob(ref.id)
              : ref.kind === "output-plan"
                ? this.getResume(ref.id)?.plan
                : undefined;
      return value ? [{ kind: ref.kind, id: value.id, revision: value.revision }] : [];
    });
  }
  private importMatchesCurrent(review: NonNullable<Session["profileReview"]>): boolean {
    return (review.importReview?.matches ?? []).every((match) => {
      const item = review.changes.find((item) => item.id === match.itemId)!;
      const current = duplicateFacts(item.change.after, this.listFacts()).map((fact) => ({
        id: fact.id,
        revision: fact.revision,
      }));
      return (
        JSON.stringify(current) ===
        JSON.stringify(match.facts.map((fact) => ({ id: fact.id, revision: fact.revision })))
      );
    });
  }

  private refreshJobInputs(session: Session): Session {
    return {
      ...session,
      tasks: session.tasks.map((value) => {
        if (
          !value.task.inputs.some((ref) => ref.kind === "job") ||
          inputsAreCurrent(value.task.inputs, this.currentInputs(value.task.inputs))
        )
          return value;
        const task = expireTask(value.task);
        return {
          ...value,
          task,
          ...(value.execution && task.state.status === "expired"
            ? { execution: { ...value.execution, phase: "expired" as const } }
            : {}),
        };
      }),
    };
  }
  private writeSession(input: Session): Session {
    const session = this.refreshJobInputs(input);
    this.validateSessionWorkspace(session);
    const previous = this.db.prepare("SELECT * FROM sessions WHERE id = ?").get(session.id);
    if (
      previous &&
      JSON.stringify(this.decode(previous, SessionSchema).workspace) !==
        JSON.stringify(session.workspace)
    )
      throw new Error("会话工作区不能改变");
    this.validateMessageSources(session);
    const next = SessionSchema.parse({ ...session, revision: session.revision + 1 });
    const result = this.db
      .prepare("UPDATE sessions SET revision = ?, payload = ? WHERE id = ? AND revision = ?")
      .run(next.revision, JSON.stringify(next), session.id, session.revision);
    if (result.changes !== 1) throw new Error("会话已被其他进程修改；本次未覆盖，请重新打开");
    return next;
  }

  private validateMessageSources(session: Session): void {
    if (session.resumeImport?.sources.some((ref) => !this.getSource(ref.id, ref.revision)))
      throw new Error("简历导入原文引用无效");
    if (session.jobFollowup) {
      const flow = session.jobFollowup;
      const review = session.suggestionReview!;
      const expected = followupInteraction(review, flow.suspended).plan;
      if (
        JSON.stringify({ ...expected, id: flow.id }) !== JSON.stringify(flow.collection.plan) ||
        JSON.stringify(flow.suspended.plan) !== JSON.stringify(suggestionsInteraction(review).plan)
      )
        throw new Error("补充事实的回答题目或返回计划无效");
      for (const source of flow.sources)
        if (JSON.stringify(this.getSource(source.id, source.revision)) !== JSON.stringify(source))
          throw new Error("补充事实来源快照无效");
      if (
        flow.profile &&
        session.profileReview?.changes.some(
          (item) =>
            !item.change.sources.some((c) =>
              flow.sources.some((s) => s.id === c.source.id && s.revision === c.source.revision),
            ),
        )
      )
        throw new Error("补充事实候选必须引用本人回答");
    }
    if (session.suggestionReview) {
      const review = session.suggestionReview;
      const row = this.read("job_revisions", review.job.id, review.job.revision);
      const job = row ? this.decode(row, JobSchema) : undefined;
      if (
        !job ||
        job.sessionId !== session.id ||
        job.requirements?.status !== "confirmed" ||
        JSON.stringify(job.requirements.items) !== JSON.stringify(review.requirements)
      )
        throw new Error("建议岗位或要求快照无效");
      for (const fact of review.facts) {
        if (JSON.stringify(this.getFact(fact.id, fact.revision)) !== JSON.stringify(fact))
          throw new Error("建议事实快照与确认修订不一致");
      }
      const expected = this.suggestionInputs(job, review.facts);
      if (expected.length !== review.inputs.length || !inputsAreCurrent(expected, review.inputs))
        throw new Error("建议输入快照无效");
      if (
        session.interaction?.plan.id === review.id &&
        JSON.stringify(session.interaction.plan) !==
          JSON.stringify(suggestionsInteraction(review).plan)
      )
        throw new Error("建议面板与计划不一致");
    }
    if (session.requirementsReview) {
      const review = session.requirementsReview;
      const row = this.read("job_revisions", review.job.id, review.job.revision);
      const job = row ? this.decode(row, JobSchema) : undefined;
      if (!job || job.sessionId !== session.id) throw new Error("岗位要求来源归属无效");
      const documents = this.requirementDocuments(job);
      if (
        review.inputs.length !== documents.length ||
        !inputsAreCurrent(
          review.inputs,
          documents.map((doc) => doc.ref),
        )
      )
        throw new Error("岗位要求输入快照无效");
      validateRequirements(review.items, documents);
      if (review.submission === "confirmed") {
        const receipts = this.db
          .prepare("SELECT * FROM job_revisions WHERE id = ?")
          .all(job.id)
          .map((row) => this.decode(row, JobSchema).requirements)
          .filter(
            (bundle) =>
              bundle?.review.id === review.id && bundle.review.revision === review.revision,
          );
        if (!receipts.length) throw new Error("岗位要求确认记录缺失");
        if (session.interaction?.plan.id === review.id) {
          const selected = reviewedRequirements(
            review,
            { ...session.interaction, status: "pending" },
            documents,
          );
          if (
            !receipts.some((bundle) => JSON.stringify(bundle?.items) === JSON.stringify(selected))
          )
            throw new Error("岗位要求提交内容与审阅选择不一致");
        }
      }
      if (
        session.interaction?.plan.id === review.id &&
        JSON.stringify(session.interaction.plan) !==
          JSON.stringify(requirementsInteraction(review).plan)
      )
        throw new Error("岗位要求面板与计划不一致");
    }
    if (session.jobDraft?.original) this.validateJD(session.jobDraft.original);
    const messages = [
      { content: session.draftContent },
      { content: session.jobDraft?.original?.material ?? [] },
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
    for (const match of session.profileReview?.importReview?.matches ?? [])
      for (const fact of match.facts) {
        const stored = this.getFact(fact.id, fact.revision);
        if (!stored || JSON.stringify(stored) !== JSON.stringify(fact))
          throw new Error("重复资料快照与历史修订不一致");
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
  prepareImageUpload(filename: string, data: Buffer): Asset {
    return manageImageBytes(dirname(this.filename), filename, data);
  }
  prepareSourceFile(data: Buffer): string {
    return manageAttachment(dirname(this.filename), data);
  }
  readSourceFile(source: Source): Buffer | undefined {
    if (source.origin.kind === "file" && source.origin.sha256)
      return readManagedAttachment(dirname(this.filename), source.origin.sha256);
    if (source.origin.kind === "image-file" || source.origin.kind === "image-transcription")
      return this.readImage(source.origin.asset.id);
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
    this.transaction(() => this.insertImports(imports));
  }
  private insertImports(imports: Imported[]): void {
    const values = imports.map((value) =>
      value.kind === "text"
        ? { kind: "text" as const, source: SourceSchema.parse(value.source) }
        : { kind: "image" as const, asset: AssetSchema.parse(value.asset) },
    );
    for (const value of values)
      if (value.kind === "image")
        this.db
          .prepare("INSERT INTO assets VALUES (?, ?, ?)")
          .run(value.asset.id, value.asset.revision, JSON.stringify(value.asset));
    for (const value of values)
      if (value.kind === "text") {
        this.validateSource(value.source);
        this.insert("source_revisions", value.source);
      }
  }

  private transaction<T>(operation: () => T, mode: "read" | "write" = "write"): T {
    this.db.exec(mode === "read" ? "BEGIN" : "BEGIN IMMEDIATE");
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

  getSourceRecordedAt(id: string, revision: number): string | undefined {
    const row = this.db
      .prepare("SELECT recorded_at FROM source_recordings WHERE id = ? AND revision = ?")
      .get(id, revision);
    return row ? z.iso.datetime().parse(row.recorded_at) : undefined;
  }
  private validateSource(source: Source): void {
    if (
      (source.origin.kind === "image-transcription" || source.origin.kind === "image-file") &&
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

  /** Search returns original confirmed facts, with their source revisions and attribution intact. */
  searchFacts(input: unknown = {}): ProfileSearchPage {
    const query = ProfileSearchSchema.parse(input);
    return this.transaction(() => {
      const { refs, total } = this.searchIndex.search(query);
      const items = refs.map((ref) => {
        const fact = this.getFact(ref.id);
        if (!fact || fact.revision !== ref.revision || fact.status !== "active")
          throw new Error("资料索引与当前修订不一致，请重建索引");
        return fact;
      });
      return { items, total, limit: query.limit, offset: query.offset };
    }, "read");
  }
  /** Rebuild only derived data; never rewrite facts, source evidence, sessions or drafts. */
  rebuildProfileIndex(): number {
    return this.transaction(() => this.searchIndex.rebuild(this.listFacts()));
  }
  retrieveRequirements(jobId: string, input: unknown = {}): RetrievalReport {
    const options = RetrievalOptionsSchema.parse(input);
    return this.transaction(() => {
      const job = this.getJob(jobId);
      if (!job?.jd || !job.requirements || job.requirements.status !== "confirmed")
        throw new Error("请先核对并确认当前岗位要求；过期要求不能用于匹配");
      const items = job.requirements.items.map((requirement) => {
        const candidates = new Map<string, ConfirmedFact>();
        for (const term of requirementTerms(requirement.text)) {
          let offset = 0;
          while (true) {
            const page = this.searchIndex.search({
              query: term,
              types: [],
              skillLevels: [],
              limit: 100,
              offset,
            });
            for (const ref of page.refs) {
              if (candidates.has(ref.id)) continue;
              const fact = this.getFact(ref.id);
              if (!fact || fact.revision !== ref.revision || fact.status !== "active")
                throw new Error("资料索引与当前修订不一致，请重建索引");
              candidates.set(fact.id, fact);
            }
            offset += page.refs.length;
            if (offset >= page.total || !page.refs.length) break;
          }
        }
        return matchRequirement(requirement, [...candidates.values()], options.perRequirement);
      });
      return buildRetrievalReport(
        { id: job.id, revision: job.revision },
        job.requirements.review,
        items,
        options.contextBytes,
        this.listFacts()
          .filter((fact) => fact.status === "active")
          .map(({ id, revision }) => ({ id, revision })),
      );
    }, "read");
  }
  suggestionInputs(job: Job, facts: ConfirmedFact[]): InputSnapshot {
    const inputs: InputSnapshot = [
      { kind: "job" as const, id: job.id, revision: job.revision },
      ...(job.requirements?.inputs.filter((ref) => ref.kind !== "job") ?? []),
      ...facts.flatMap((fact) => [
        { kind: "profile" as const, id: fact.id, revision: fact.revision },
        ...fact.sources.map((c) => ({ kind: "source" as const, ...c.source })),
      ]),
    ];
    const unique = new Map<string, InputSnapshot[number]>();
    for (const ref of inputs) {
      const key = `${ref.kind}:${ref.id}`;
      const previous = unique.get(key);
      if (previous && previous.revision !== ref.revision)
        throw new Error("建议来源引用包含多个修订，请重新核对资料");
      unique.set(key, ref);
    }
    return [...unique.values()];
  }
  beginJobFollowup(input: unknown): Session {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const review = requested.suggestionReview;
      const suspended = requested.interaction;
      if (
        !stored ||
        stored.revision !== requested.revision ||
        requested.jobFollowup ||
        !review ||
        !suspended ||
        JSON.stringify(stored.suggestionReview) !== JSON.stringify(review) ||
        !inputsAreCurrent(review.inputs, this.currentInputs(review.inputs)) ||
        JSON.stringify(suspended.plan) !== JSON.stringify(suggestionsInteraction(review).plan)
      )
        throw new Error("建议或会话依据已变化，请重新核对后补充事实");
      const collection = followupInteraction(review, suspended);
      return this.writeSession({
        ...requested,
        interaction: collection,
        jobFollowup: {
          id: collection.plan.id,
          revision: 1,
          suggestion: { id: review.id, revision: review.revision },
          suspended,
          collection,
          sources: [],
          profile: null,
        },
      });
    });
  }
  recordJobFollowup(input: unknown, discussion?: string): Session {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const flow = requested.jobFollowup;
      if (
        !stored ||
        !flow ||
        stored.revision !== requested.revision ||
        stored.jobFollowup?.id !== flow.id ||
        stored.jobFollowup.revision !== flow.revision ||
        JSON.stringify(stored.jobFollowup.suspended) !== JSON.stringify(flow.suspended) ||
        !inputsAreCurrent(
          requested.suggestionReview!.inputs,
          this.currentInputs(requested.suggestionReview!.inputs),
        )
      )
        throw new Error("补充事实或原岗位依据已变化，回答已保留");
      const answers =
        discussion === undefined
          ? followupAnswers(flow.collection)
          : [{ id: "discussion", text: discussion }];
      if (!answers.length || answers.every((answer) => !answer.text.trim()))
        throw new Error("没有补充回答；可以返回原建议继续");
      const sources = answers.map((answer) =>
        SourceSchema.parse({
          id: randomUUID(),
          revision: 1,
          kind: "source",
          origin: { kind: "user-statement" },
          text: answer.text,
        }),
      );
      for (const source of sources) this.insert("source_revisions", source);
      return this.writeSession({
        ...requested,
        jobFollowup: {
          ...flow,
          revision: flow.revision + 1,
          sources: discussion === undefined ? sources : [...flow.sources, ...sources],
        },
        messages: [
          ...requested.messages,
          ...sources.map((source, i) => ({
            id: source.id,
            role: "user" as const,
            text: source.text,
            content: [
              {
                kind: "text" as const,
                text: source.text,
                importMethod: "typed" as const,
                source: { id: source.id, revision: source.revision },
              },
            ],
            inputs: [{ kind: "source" as const, id: source.id, revision: source.revision }],
            discussionId: answers[i]!.id,
          })),
        ],
      });
    });
  }
  stageJobFollowupManual(input: unknown, contentInput: unknown): Session {
    const requested = SessionSchema.parse(input);
    const content = ProfileContentSchema.parse(contentInput);
    return this.transaction(() => {
      const flow = requested.jobFollowup;
      const stored = this.getSession(requested.id);
      if (
        !flow ||
        flow.profile ||
        !flow.sources.length ||
        !stored ||
        stored.revision !== requested.revision ||
        JSON.stringify(stored.jobFollowup) !== JSON.stringify(flow) ||
        !inputsAreCurrent(
          requested.suggestionReview!.inputs,
          this.currentInputs(requested.suggestionReview!.inputs),
        )
      )
        throw new Error("补充回答或依据已变化，请返回重新核对");
      const batch = ExtractionBatchSchema.parse({
        id: randomUUID(),
        revision: 1,
        taskId: `manual/${flow.id}`,
        attemptId: randomUUID(),
        purpose: "本人整理证据缺口回答",
        sources: flow.sources,
        questions: [],
        status: "unreviewed",
        candidates: [
          {
            id: "followup-candidate",
            content,
            reason: "本人依据补充回答整理，尚待确认",
            support: "supported",
            sources: flow.sources.map((source) => ({
              source: { id: source.id, revision: source.revision },
              start: 0,
              end: source.text.length,
              quote: source.text,
            })),
          },
        ],
      });
      const review = extractionReview(
        batch,
        [
          { kind: "job", ...requested.suggestionReview!.job },
          ...flow.sources.map((source) => ({
            kind: "source" as const,
            id: source.id,
            revision: source.revision,
          })),
        ],
        this.listFacts(),
        flow.sources,
        true,
      );
      return this.writeSession({
        ...requested,
        jobFollowup: { ...flow, profile: { id: review.id, revision: review.revision } },
        profileReview: review,
        interaction: reviewInteraction(review),
        extractions: [...requested.extractions, batch],
      });
    });
  }
  submitJobFollowup(
    input: unknown,
    expectedRevision: number,
    decision: "confirm" | "reject" = "confirm",
  ): { session: Session; facts: ConfirmedFact[]; outcome: "applied" | "unchanged" } {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const flow = stored?.jobFollowup;
      if (!flow) {
        if (
          stored?.profileReview?.submission &&
          stored.profileReview.id === requested.profileReview?.id
        )
          return { session: stored, facts: [], outcome: "unchanged" };
        throw new Error("补充事实流程已变化，请重新打开");
      }
      if (!flow.profile || JSON.stringify(requested.jobFollowup) !== JSON.stringify(flow))
        throw new Error("补充事实返回进度已变化");
      if (
        decision === "confirm" &&
        !inputsAreCurrent(
          requested.suggestionReview!.inputs,
          this.currentInputs(requested.suggestionReview!.inputs),
        )
      )
        throw new Error("原岗位建议依据已过期；补充事实整批未提交，选择已保留");
      const result = this.submitProfileReviewTransaction(requested, expectedRevision, decision);
      const review = requested.suggestionReview!;
      const job = this.getJob(review.job.id)!;
      let nextReview = review;
      let interaction = flow.suspended;
      if (result.facts.length) {
        const facts = [
          ...new Map(
            [
              ...review.facts
                .map((fact) => this.getFact(fact.id)!)
                .filter((fact) => fact.status === "active"),
              ...result.facts,
            ].map((fact) => [fact.id, fact]),
          ).values(),
        ];
        const updated = refreshSuggestions(
          review,
          flow.suspended,
          facts,
          this.suggestionInputs(job, facts),
        );
        nextReview = updated.review;
        interaction = updated.interaction;
      }
      const session = this.writeSession({
        ...result.session,
        suggestionReview: nextReview,
        interaction,
        jobFollowup: null,
      });
      return { ...result, session };
    });
  }
  skipJobFollowup(input: unknown): Session {
    const requested = SessionSchema.parse(input);
    if (requested.jobFollowup?.profile)
      return this.submitJobFollowup(requested, requested.jobFollowup.profile.revision, "reject")
        .session;
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const flow = requested.jobFollowup;
      if (
        !flow ||
        stored?.revision !== requested.revision ||
        stored.jobFollowup?.id !== flow.id ||
        JSON.stringify(stored.jobFollowup.suspended) !== JSON.stringify(flow.suspended)
      )
        throw new Error("补充事实进度已变化");
      return this.writeSession({ ...requested, interaction: flow.suspended, jobFollowup: null });
    });
  }
  prepareJobSuggestions(
    jobRef: RevisionRef,
    input: unknown,
    facts: ConfirmedFact[],
    previous: SuggestionReview | null = null,
  ): SuggestionReview {
    const job = this.getJob(jobRef.id);
    if (!job || job.revision !== jobRef.revision || job.requirements?.status !== "confirmed")
      throw new Error("岗位要求已过期，请重新核对");
    for (const fact of facts)
      if (
        fact.status !== "active" ||
        JSON.stringify(this.getFact(fact.id)) !== JSON.stringify(fact)
      )
        throw new Error("建议事实已变化，请重新生成");
    return prepareSuggestions(
      input,
      {
        job: jobRef,
        inputs: this.suggestionInputs(job, facts),
        requirements: job.requirements.items,
        facts,
      },
      previous,
    );
  }
  submitSuggestions(
    input: unknown,
    revision: number,
    decision: "prepare" | "discard" = "prepare",
  ): Session {
    const requested = SessionSchema.parse(input);
    return this.transaction(() => {
      const stored = this.getSession(requested.id);
      const review = stored?.suggestionReview;
      const panel = requested.interaction;
      if (
        !stored ||
        !review ||
        !panel ||
        review.id !== requested.suggestionReview?.id ||
        review.revision !== revision ||
        panel.plan.id !== review.id ||
        panel.plan.revision !== revision
      )
        throw new Error("建议计划版本已变化");
      if (review.submission) return stored;
      if (
        stored.revision !== requested.revision ||
        JSON.stringify(review) !== JSON.stringify(requested.suggestionReview) ||
        stored.interaction?.status !== "pending" ||
        panel.status !== "pending"
      )
        throw new Error("建议或会话已变化，选择未提交");
      let selected: { id: string; text: string }[] = [];
      if (decision === "prepare") {
        if (panel.index !== panel.plan.questions.length || panel.summaryRevision !== revision)
          throw new Error("请先核对最终汇总");
        selected = selectedSuggestions(review, panel, this.currentInputs(review.inputs));
      }
      return this.writeSession(
        SessionSchema.parse({
          ...requested,
          interaction:
            decision === "prepare"
              ? confirmInteraction(panel, revision, this.currentInputs(review.inputs))
              : abandonInteraction(panel),
          suggestionReview: {
            ...review,
            submission: { status: decision === "prepare" ? "prepared" : "discarded", selected },
          },
        }),
      );
    });
  }
  isRetrievalCurrent(report: RetrievalReport): boolean {
    const job = this.getJob(report.job.id);
    const profile = this.listFacts()
      .filter((fact) => fact.status === "active")
      .map(({ id, revision }) => ({ id, revision }));
    return (
      job?.revision === report.job.revision &&
      job.requirements?.status === "confirmed" &&
      profile.length === report.profile.length &&
      report.profile.every((ref) =>
        profile.some((current) => current.id === ref.id && current.revision === ref.revision),
      )
    );
  }
  locateFactSource(refInput: RevisionRef, citationIndex: number): EvidenceLocation {
    const ref = RevisionRefSchema.parse(refInput);
    const fact = this.getFact(ref.id, ref.revision);
    const citation = fact?.sources[z.int().nonnegative().parse(citationIndex)];
    if (!citation) throw new Error("该资料修订或引用不存在");
    return this.locateSource(citation.source, citation);
  }
  locateRequirementSource(
    refInput: RevisionRef,
    requirementId: string,
    citationIndex: number,
  ): EvidenceLocation {
    const ref = RevisionRefSchema.parse(refInput);
    const job = this.getJob(ref.id, ref.revision);
    const citation = job?.requirements?.items.find((item) => item.id === requirementId)?.citations[
      z.int().nonnegative().parse(citationIndex)
    ];
    if (!citation) throw new Error("该岗位要求修订或引用不存在");
    if (citation.document.kind === "source") return this.locateSource(citation.document, citation);
    const original = this.getJob(citation.document.id, citation.document.revision);
    if (!original?.jd || original.jd.text.slice(citation.start, citation.end) !== citation.quote)
      throw new Error("JD 引用无效");
    return {
      label: `${original.name} · 已核对 JD`,
      revision: original.revision,
      text: original.jd.text,
      start: citation.start,
      end: citation.end,
      quote: citation.quote,
      images: original.jd.material.flatMap((part) => {
        if (part.kind !== "image") return [];
        const asset = this.getAsset(part.asset.id, part.asset.revision);
        if (!asset) throw new Error("JD 图片来源缺失");
        return [asset];
      }),
    };
  }
  private locateSource(
    ref: RevisionRef,
    citation: { start: number; end: number; quote: string },
  ): EvidenceLocation {
    const source = this.getSource(ref.id, ref.revision);
    if (!source || source.text.slice(citation.start, citation.end) !== citation.quote)
      throw new Error("来源修订或片段无效");
    const image =
      source.origin.kind === "image-transcription"
        ? this.getAsset(source.origin.asset.id, source.origin.asset.revision)
        : undefined;
    if (source.origin.kind === "image-transcription" && !image) throw new Error("图片来源缺失");
    return {
      label: image
        ? `图片识别文本 · ${image.filename}`
        : source.origin.kind === "file"
          ? source.origin.filename
          : "用户原文",
      revision: source.revision,
      text: source.text,
      ...citation,
      ...(image ? { image } : {}),
    };
  }
  private validateDraftTarget(draft: ProfileDraft): void {
    if (
      draft.target &&
      (draft.target.id !== draft.id ||
        !this.getFact(draft.target.id, draft.target.revision) ||
        this.getFact(draft.target.id, draft.target.revision)?.content.type !== draft.type)
    )
      throw new Error("资料草稿的原修订无效");
    for (const ref of draft.replaces ?? []) {
      const row =
        ref.revision === null
          ? this.db.prepare("SELECT * FROM profile_drafts WHERE id = ?").get(ref.id)
          : undefined;
      if (
        ref.revision !== null
          ? this.getFact(ref.id, ref.revision)?.content.type !== "skill"
          : row && this.decode(row, ProfileDraftSchema).type !== "skill"
      )
        throw new Error("技能草稿的原修订无效");
    }
  }
  listProfileDrafts(): ProfileDraft[] {
    return this.db
      .prepare("SELECT * FROM profile_drafts ORDER BY rowid")
      .all()
      .map((row) => validateProfileDraft(this.decode(row, ProfileDraftSchema)));
  }
  saveProfileDraft(input: ProfileDraft, expectedRevision: number | null): ProfileDraft {
    const draft = validateProfileDraft(input);
    return this.transaction(() => {
      this.validateDraftTarget(draft);
      const current = this.db
        .prepare("SELECT revision FROM profile_drafts WHERE id = ?")
        .get(draft.id);
      if ((current?.revision ?? null) !== expectedRevision)
        throw new Error("资料草稿已变更，本次未覆盖");
      const saved = { ...draft, revision: (expectedRevision ?? 0) + 1 };
      this.db
        .prepare(
          "INSERT INTO profile_drafts VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, payload = excluded.payload",
        )
        .run(saved.id, saved.revision, JSON.stringify(saved));
      return saved;
    });
  }
  removeProfileDraft(id: string, expectedRevision: number | null): void {
    this.transaction(() => {
      const current = this.db.prepare("SELECT revision FROM profile_drafts WHERE id = ?").get(id);
      if ((current?.revision ?? null) !== expectedRevision)
        throw new Error("资料草稿已变更，本次未覆盖");
      this.db.prepare("DELETE FROM profile_drafts WHERE id = ?").run(id);
    });
  }
  /** Manual editing, archiving and history restoration share one revision-checked transaction. */
  applyProfileChange(input: {
    id: string;
    expectedRevision: number | null;
    content: ProfileContent;
    status: ConfirmedFact["status"];
    sources?: ConfirmedFact["sources"];
    retainImportedSources?: boolean;
    draft?: { id: string; revision: number };
  }): ConfirmedFact {
    return this.transaction(() => this.writeProfileChange(input));
  }
  private writeProfileChange(input: {
    id: string;
    expectedRevision: number | null;
    content: ProfileContent;
    status: ConfirmedFact["status"];
    sources?: ConfirmedFact["sources"];
    retainImportedSources?: boolean;
    draft?: { id: string; revision: number };
  }): ConfirmedFact {
    const content = ProfileContentSchema.parse(input.content);
    const previous = this.getFact(input.id);
    if ((previous?.revision ?? null) !== input.expectedRevision)
      throw new ProfileRevisionConflict();
    if (previous && previous.content.type !== content.type) throw new Error("编辑不能改变资料类型");
    let sources = input.sources;
    if (!sources) {
      const text = describeContent(content);
      const source = SourceSchema.parse({
        id: randomUUID(),
        revision: 1,
        kind: "source",
        origin: { kind: "user-statement" },
        text,
      });
      this.insert("source_revisions", source);
      sources = [
        ...(input.retainImportedSources
          ? (previous?.sources ?? []).filter(
              (citation) =>
                this.getSource(citation.source.id, citation.source.revision)?.origin.kind !==
                "user-statement",
            )
          : []),
        { source: { id: source.id, revision: 1 }, start: 0, end: text.length, quote: text },
      ];
    }
    const saved = ConfirmedFactSchema.parse({
      id: input.id,
      revision: (previous?.revision ?? 0) + 1,
      kind: "confirmed-fact",
      status: input.status,
      content,
      sources,
    });
    this.validateFact(saved);
    this.insert("fact_revisions", saved);
    if (input.draft) {
      const row = this.db
        .prepare("SELECT revision FROM profile_drafts WHERE id = ?")
        .get(input.draft.id);
      if (row?.revision !== input.draft.revision) throw new Error("资料草稿已变更，本次未覆盖");
      this.db.prepare("DELETE FROM profile_drafts WHERE id = ?").run(input.draft.id);
    }
    return saved;
  }
  restoreProfileState(input: ProfileStateChange): { fact?: ConfirmedFact; draft?: ProfileDraft } {
    return this.restoreProfileStates([input])[0]!;
  }
  restoreProfileStates(
    inputs: ProfileStateChange[],
  ): { fact?: ConfirmedFact; draft?: ProfileDraft }[] {
    return this.transaction(() => {
      if (new Set(inputs.map((input) => input.id)).size !== inputs.length)
        throw new Error("资料操作包含重复记录");
      // Validate every member before writing; a skill text edit replaces several old records.
      for (const input of inputs) {
        const current = this.getFact(input.id);
        const row = this.db
          .prepare("SELECT revision FROM profile_drafts WHERE id = ?")
          .get(input.id);
        if (
          (current?.revision ?? null) !== input.expectedRevision ||
          (row?.revision ?? null) !== input.expectedDraft
        )
          throw new Error("资料已变更，本次未覆盖；本地编辑仍保留");
      }
      return inputs.map((input) => {
        const current = this.getFact(input.id);
        const fact = input.fact
          ? this.writeProfileChange({
              id: input.id,
              expectedRevision: input.expectedRevision,
              ...input.fact,
            })
          : current;
        let draft: ProfileDraft | undefined;
        if (input.draft) {
          draft = validateProfileDraft({
            ...input.draft,
            revision: (input.expectedDraft ?? 0) + 1,
            ...(fact ? { target: { id: fact.id, revision: fact.revision } } : {}),
          });
          this.validateDraftTarget(draft);
          this.db
            .prepare(
              "INSERT INTO profile_drafts VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, payload = excluded.payload",
            )
            .run(draft.id, draft.revision, JSON.stringify(draft));
        } else this.db.prepare("DELETE FROM profile_drafts WHERE id = ?").run(input.id);
        return { ...(fact ? { fact } : {}), ...(draft ? { draft } : {}) };
      });
    });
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

  private insert(table: Table, value: Source | ConfirmedFact | Job): void {
    this.db
      .prepare(`INSERT INTO ${table} (id, revision, payload) VALUES (?, ?, ?)`)
      .run(value.id, value.revision, JSON.stringify(value));
    if (value.kind === "source")
      this.db
        .prepare("INSERT INTO source_recordings VALUES (?, ?, ?)")
        .run(value.id, value.revision, new Date().toISOString());
    if (table === "fact_revisions" && value.kind === "confirmed-fact")
      this.searchIndex.write(value);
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
