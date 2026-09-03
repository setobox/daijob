import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { JobRecord, ProfileRecord, SelectInteraction } from "../domain/index.js";
import type { JobService } from "../jobs/index.js";
import type { ProfileService } from "../profiles/index.js";
import {
  resumeFileNameSchema,
  type ResumeDocument,
  type ResumeGenerator,
  type ResumeService,
} from "../resumes/index.js";
import type { ToolContext, ToolDefinition } from "./types.js";

const resumeGenerateInputSchema = z.strictObject({
  mode: z.enum(["auto", "general", "targeted"]).default("auto"),
  profileId: z.string().trim().min(1).optional(),
  jobId: z.string().trim().min(1).optional(),
});

const resumeEditInputSchema = z.strictObject({
  resumeFile: resumeFileNameSchema.optional(),
  instructions: z.string().trim().min(1),
  profileId: z.string().trim().min(1).optional(),
  jobId: z.string().trim().min(1).optional(),
});

type ResumeGenerateInput = z.infer<typeof resumeGenerateInputSchema>;
type ResumeEditToolInput = z.infer<typeof resumeEditInputSchema>;

export interface ResumeToolOutput {
  document: ResumeDocument;
  title: string;
  sessionId: string;
}

export interface ResumeToolDependencies {
  profiles: ProfileService;
  jobs: JobService;
  resumes: ResumeService;
  generator?: ResumeGenerator;
  now?: () => Date;
  createId?: () => string;
}

function ownerSession(context: ToolContext) {
  return context.sessionSnapshot.find((session) => session.id === context.sessionId);
}

function requestedJobId(
  context: ToolContext,
  input: { jobId?: string | undefined },
): string | undefined {
  return input.jobId ?? ownerSession(context)?.jobId;
}

function requestedProfileId(
  context: ToolContext,
  input: { profileId?: string | undefined },
  profiles: ProfileService,
): string | undefined {
  return input.profileId ?? ownerSession(context)?.profileId ?? profiles.currentProfileId;
}

function safeFilePart(value: string, fallback: string): string {
  const sanitized = value
    .trim()
    .replaceAll(/[<>:"/\\|?*]/gu, "-")
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/-+/gu, "-")
    .replaceAll(/^[. -]+|[. -]+$/gu, "");
  return sanitized || fallback;
}

async function resolveContext(
  context: ToolContext,
  input: { profileId?: string | undefined; jobId?: string | undefined },
  dependencies: ResumeToolDependencies,
): Promise<{
  profile: ProfileRecord;
  job?: JobRecord;
  profileMarkdown: string;
  jobContext?: string;
}> {
  const jobId = requestedJobId(context, input);
  const job = jobId ? await dependencies.jobs.get(jobId) : undefined;
  const profileId =
    input.profileId ?? job?.profileId ?? requestedProfileId(context, input, dependencies.profiles);
  if (!profileId) {
    throw new Error("尚未选择个人信息。请先执行 /add 或选择 Profile。");
  }
  if (job && job.profileId !== profileId) {
    throw new Error("所选 Job 与个人信息不匹配，请重新选择。");
  }
  const profile = await dependencies.profiles.get(profileId);
  const profileMarkdown = await dependencies.profiles.readMarkdown(profile.id);
  return {
    profile,
    ...(job === undefined ? {} : { job }),
    profileMarkdown,
    ...(job === undefined ? {} : { jobContext: await dependencies.jobs.readContext(job.id) }),
  };
}

async function recordResumeContent(
  context: ToolContext,
  output: ResumeDocument,
  title: string,
  dependencies: ResumeToolDependencies,
): Promise<void> {
  const session = await context.sessions.get(context.sessionId);
  const createdAt = (dependencies.now ?? (() => new Date()))().toISOString();
  await context.sessions.save({
    ...session,
    updatedAt: createdAt,
    contents: [
      ...session.contents,
      {
        id: (dependencies.createId ?? randomUUID)(),
        kind: "resume",
        title,
        markdown: output.markdown,
        createdAt,
      },
    ],
  });
}

function resumePresentation(result: ResumeToolOutput) {
  return {
    kind: "resume-created" as const,
    message: `简历已生成：${result.document.absolutePath}`,
    markdownPath: result.document.absolutePath,
    markdown: result.document.markdown,
    title: result.title,
  };
}

export function createResumeTools(
  dependencies: ResumeToolDependencies,
): [
  ToolDefinition<ResumeGenerateInput, ResumeToolOutput>,
  ToolDefinition<ResumeEditToolInput, ResumeToolOutput>,
] {
  const generate: ToolDefinition<ResumeGenerateInput, ResumeToolOutput> = {
    id: "resume.generate",
    title: "生成简历",
    description: "根据已确认的个人信息生成通用或 Job 定向 Markdown 简历，并创建新版本。",
    inputSchema: resumeGenerateInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    async checkAvailability() {
      if (!dependencies.generator) {
        return {
          available: false,
          reason: "当前未加载可用于生成简历的模型。",
          suggestion: "请配置 DAIJOB_MODEL 后重新执行 /resume generate。",
        };
      }
      return (await dependencies.profiles.list()).length > 0
        ? { available: true }
        : {
            available: false,
            reason: "尚未创建个人信息。",
            suggestion: "请先执行 /add 导入简历并确认个人信息。",
          };
    },
    interaction: {
      isRequired(context, input) {
        return (
          requestedJobId(context, input) === undefined &&
          !(
            input.mode === "general" &&
            requestedProfileId(context, input, dependencies.profiles) !== undefined
          )
        );
      },
      async create(context, _input, toolCallId) {
        const [jobs, profiles] = await Promise.all([
          dependencies.jobs.list(),
          dependencies.profiles.list(),
        ]);
        return {
          id: `${toolCallId}-resume-context`,
          toolCallId,
          kind: "select",
          title: "选择简历类型",
          message: "请选择一个 Job 生成定向简历，或选择个人信息生成通用简历。",
          createdAt: (dependencies.now ?? (() => new Date()))().toISOString(),
          options: [
            ...jobs.map((job) => ({
              id: `job.${job.id}`,
              label: `定向：${job.company} / ${job.role}`,
            })),
            ...profiles.map((profile) => ({
              id: `profile.${profile.id}`,
              label: `通用：${profile.name} / ${profile.targetRole}`,
            })),
          ],
        } satisfies SelectInteraction;
      },
      resolve(input, value) {
        if (typeof value !== "string") {
          return input;
        }
        if (value.startsWith("job.")) {
          return { ...input, mode: "targeted", jobId: value.slice(4) };
        }
        if (value.startsWith("profile.")) {
          return { ...input, mode: "general", profileId: value.slice(8) };
        }
        return input;
      },
    },
    async execute(context, input) {
      const generator = dependencies.generator;
      if (!generator) {
        throw new Error("当前未加载可用于生成简历的模型。");
      }
      const resolved = await resolveContext(context, input, dependencies);
      if (input.mode === "targeted" && !resolved.job) {
        throw new Error("定向简历需要先选择 Job。");
      }
      const markdown = await generator.generate({
        profileMarkdown: resolved.profileMarkdown,
        ...(resolved.jobContext === undefined ? {} : { jobContext: resolved.jobContext }),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const title = resolved.job
        ? `${resolved.job.company} / ${resolved.job.role} 定向简历`
        : `${resolved.profile.name} / ${resolved.profile.targetRole} 通用简历`;
      const fileStem = resolved.job
        ? `${safeFilePart(resolved.job.company, "公司")}-${safeFilePart(resolved.job.role, "岗位")}-简历`
        : `${safeFilePart(resolved.profile.name, "个人")}-${safeFilePart(resolved.profile.targetRole, "岗位")}-简历`;
      const document = await dependencies.resumes.create(fileStem, markdown);
      try {
        await recordResumeContent(context, document, title, dependencies);
      } catch (error) {
        await dependencies.resumes.remove(document.fileName);
        throw error;
      }
      return { document, title, sessionId: context.sessionId };
    },
    present: resumePresentation,
  };

  const edit: ToolDefinition<ResumeEditToolInput, ResumeToolOutput> = {
    id: "resume.edit",
    title: "修改简历",
    description: "按用户要求修改 .daijob 中已有的 Markdown 简历，并创建新版本且不覆盖原文件。",
    inputSchema: resumeEditInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    async checkAvailability() {
      if (!dependencies.generator) {
        return {
          available: false,
          reason: "当前未加载可用于修改简历的模型。",
          suggestion: "请配置 DAIJOB_MODEL 后重新执行 /resume edit。",
        };
      }
      if ((await dependencies.profiles.list()).length === 0) {
        return {
          available: false,
          reason: "尚未创建个人信息。",
          suggestion: "请先执行 /add 导入简历并确认个人信息。",
        };
      }
      return (await dependencies.resumes.list()).length > 0
        ? { available: true }
        : {
            available: false,
            reason: "尚无可修改的简历。",
            suggestion: "请先执行 /resume generate 生成一份简历。",
          };
    },
    interaction: {
      isRequired(context, input) {
        return (
          requestedProfileId(context, input, dependencies.profiles) === undefined ||
          input.resumeFile === undefined
        );
      },
      async create(context, input, toolCallId) {
        const createdAt = (dependencies.now ?? (() => new Date()))().toISOString();
        if (requestedProfileId(context, input, dependencies.profiles) === undefined) {
          const profiles = await dependencies.profiles.list();
          return {
            id: `${toolCallId}-profile`,
            toolCallId,
            kind: "select",
            title: "选择个人信息",
            message: "请选择用于核验简历事实的个人信息。",
            createdAt,
            options: profiles.map((profile) => ({
              id: `profile.${profile.id}`,
              label: `${profile.name} / ${profile.targetRole}`,
            })),
          } satisfies SelectInteraction;
        }
        const resumes = await dependencies.resumes.list();
        return {
          id: `${toolCallId}-resume`,
          toolCallId,
          kind: "select",
          title: "选择简历",
          message: "请选择需要修改的简历版本。",
          createdAt,
          options: resumes.map((resume, index) => ({
            id: `resume.${index}`,
            label: resume.fileName,
            description: resume.fileName,
          })),
        } satisfies SelectInteraction;
      },
      resolve(input, value, interaction) {
        if (typeof value !== "string" || interaction.kind !== "select") {
          return input;
        }
        if (value.startsWith("profile.")) {
          return { ...input, profileId: value.slice(8) };
        }
        const selected = interaction.options.find((option) => option.id === value);
        return selected?.description ? { ...input, resumeFile: selected.description } : input;
      },
    },
    async execute(context, input) {
      const generator = dependencies.generator;
      if (!generator) {
        throw new Error("当前未加载可用于修改简历的模型。");
      }
      if (!input.resumeFile) {
        throw new Error("尚未选择需要修改的简历。");
      }
      const [resolved, source] = await Promise.all([
        resolveContext(context, input, dependencies),
        dependencies.resumes.read(input.resumeFile),
      ]);
      const markdown = await generator.edit({
        resumeMarkdown: source.markdown,
        instructions: input.instructions,
        profileMarkdown: resolved.profileMarkdown,
        ...(resolved.jobContext === undefined ? {} : { jobContext: resolved.jobContext }),
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const fileStem = source.fileName.replace(/\(\d+\)\.md$/u, "").replace(/\.md$/u, "");
      const title = `${fileStem} 修改版`;
      const document = await dependencies.resumes.create(fileStem, markdown);
      try {
        await recordResumeContent(context, document, title, dependencies);
      } catch (error) {
        await dependencies.resumes.remove(document.fileName);
        throw error;
      }
      return { document, title, sessionId: context.sessionId };
    },
    present: resumePresentation,
  };

  return [generate, edit];
}

export {
  resumeEditInputSchema,
  resumeGenerateInputSchema,
  type ResumeEditToolInput,
  type ResumeGenerateInput,
};
