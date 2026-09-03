import { randomUUID } from "node:crypto";
import type { JobRecord } from "../domain/index.js";
import type { LocalDataStore } from "../storage/index.js";
import { LocalJobRepository, type JobRepository } from "./job-repository.js";
import { jobDraftSchema, type JobDraft } from "./types.js";

export interface CreatedJob {
  job: JobRecord;
  jdMarkdown: string;
  absolutePath: string;
}

export interface JobServiceOptions {
  repository?: JobRepository;
  now?: () => Date;
  createId?: () => string;
}

export interface JobService {
  create(draft: JobDraft): Promise<CreatedJob>;
  get(jobId: string): Promise<JobRecord>;
  list(): Promise<JobRecord[]>;
  readJd(jobId: string): Promise<string>;
  readContext(jobId: string): Promise<string>;
  remove(jobId: string): Promise<void>;
}

function normalizeMarkdown(markdown: string): string {
  return `${markdown.replaceAll("\r\n", "\n").replaceAll("\r", "\n").trim()}\n`;
}

function listOrFallback(items: string[]): string {
  return items.length > 0 ? items.join("、") : "JD 未明确";
}

export function formatJobSummary(job: JobRecord): string {
  return [
    `${job.company} / ${job.role}`,
    `技术栈要求：${listOrFallback(job.techStack)}`,
    `核心职责：${listOrFallback(job.responsibilities)}`,
    `明显风险/待确认：${
      job.requirements.length > 0
        ? `需结合个人信息逐项确认 ${job.requirements.join("、")}`
        : "JD 未明确硬性要求，建议向招聘方确认"
    }`,
    "请问您需要沟通话术、简历适配、自我介绍，还是面试准备？",
  ].join("\n");
}

export function createJobService(
  store: LocalDataStore,
  options: JobServiceOptions = {},
): JobService {
  const repository = options.repository ?? new LocalJobRepository(store);
  const now = options.now ?? (() => new Date());
  const createId = options.createId ?? randomUUID;

  return {
    async create(input) {
      const draft = jobDraftSchema.parse(input);
      const id = createId();
      const timestamp = now().toISOString();
      const jdMarkdown = normalizeMarkdown(draft.jdMarkdown);
      const relativePath = `jobs/${id}/jd.md`;
      const absolutePath = await store.writeNewText(relativePath, jdMarkdown);
      const job: JobRecord = {
        id,
        profileId: draft.profileId,
        company: draft.analysis.company,
        role: draft.analysis.role,
        jdPath: relativePath,
        techStack: draft.analysis.techStack,
        responsibilities: draft.analysis.responsibilities,
        requirements: draft.analysis.requirements,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      try {
        await repository.save(job);
      } catch (error) {
        await store.removeDirectory(`jobs/${id}`);
        throw error;
      }
      return { job, jdMarkdown, absolutePath };
    },
    get(jobId) {
      return repository.get(jobId);
    },
    async list() {
      const jobs = await repository.list();
      return jobs.toSorted(
        (left, right) =>
          right.updatedAt.localeCompare(left.updatedAt) || left.id.localeCompare(right.id),
      );
    },
    async readJd(jobId) {
      const job = await repository.get(jobId);
      return store.readText(job.jdPath);
    },
    async readContext(jobId) {
      const job = await repository.get(jobId);
      const jd = await store.readText(job.jdPath);
      return [
        `公司：${job.company}`,
        `岗位：${job.role}`,
        `技术栈：${listOrFallback(job.techStack)}`,
        `职责：${listOrFallback(job.responsibilities)}`,
        `核心要求：${listOrFallback(job.requirements)}`,
        "",
        "原始 JD：",
        jd.trim(),
      ].join("\n");
    },
    async remove(jobId) {
      await repository.get(jobId);
      await store.removeDirectory(`jobs/${jobId}`);
    },
  };
}
