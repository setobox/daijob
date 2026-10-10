import { jobTaskTitle } from "../sessions/task-title.js";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SelectInteraction, SessionRecord } from "../domain/index.js";
import {
  formatJobSummary,
  jobAnalysisSchema,
  type CreatedJob,
  type JobAnalyzer,
  type JobService,
  type JobSourceReader,
} from "../jobs/index.js";
import type { ProfileService } from "../profiles/index.js";
import type { ToolContext, ToolDefinition } from "./types.js";

const jobCreateInputSchema = z.strictObject({
  jd: z.string().trim().min(1),
  profileId: z.string().trim().min(1).optional(),
  sourceMode: z.enum(["auto", "text", "file"]).default("auto"),
  analysis: jobAnalysisSchema.optional(),
});

type JobCreateInput = z.infer<typeof jobCreateInputSchema>;
type JobCreateOutput = CreatedJob & { session: SessionRecord; summary: string };

export interface JobToolDependencies {
  profiles: ProfileService;
  jobs: JobService;
  sourceReader: JobSourceReader;
  analyzer?: JobAnalyzer;
  now?: () => Date;
  createId?: () => string;
}

function resolveProfileId(
  context: ToolContext,
  input: JobCreateInput,
  profiles: ProfileService,
): string | undefined {
  const owner = context.sessionSnapshot.find((session) => session.id === context.sessionId);
  return input.profileId ?? owner?.profileId ?? profiles.currentProfileId;
}

async function removeCreatedSession(context: ToolContext, sessionId: string): Promise<void> {
  try {
    await context.sessions.delete(sessionId);
  } catch {
    // Keep the original failure; recovery can still identify the incomplete session on restart.
  }
}

export function createJobTool(
  dependencies: JobToolDependencies,
): ToolDefinition<JobCreateInput, JobCreateOutput> {
  const now = dependencies.now ?? (() => new Date());
  const createId = dependencies.createId ?? randomUUID;

  return {
    id: "job.create",
    title: "新增 Job",
    description: "读取并分析 JD，创建绑定个人信息的 Job 会话。",
    inputSchema: jobCreateInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    async checkAvailability(context, input) {
      const profileId = resolveProfileId(context, input, dependencies.profiles);
      if (!profileId && (await dependencies.profiles.list()).length === 0) {
        return {
          available: false,
          reason: "尚未创建个人信息。",
          suggestion: "请先执行 /add 导入简历并确认个人信息。",
        };
      }
      if (!input.analysis && !dependencies.analyzer) {
        return {
          available: false,
          reason: "当前未加载可用于分析 JD 的模型。",
          suggestion: "请配置 DAIJOB_MODEL 后重新执行 /job。",
        };
      }
      return { available: true };
    },
    interaction: {
      isRequired(context, input) {
        return resolveProfileId(context, input, dependencies.profiles) === undefined;
      },
      async create(context, _input, toolCallId) {
        const profiles = await dependencies.profiles.list();
        return {
          id: `${toolCallId}-profile-select`,
          toolCallId,
          kind: "select",
          title: "选择个人信息",
          message: "请选择用于分析该 JD 的个人信息。",
          createdAt: now().toISOString(),
          options: profiles.map((profile) => ({
            id: profile.id,
            label: `${profile.name} / ${profile.targetRole}`,
          })),
          initialOptionId: profiles[0]?.id,
        } satisfies SelectInteraction;
      },
      resolve(input, value, interaction) {
        if (interaction.kind !== "select") {
          return input;
        }
        const profileId =
          typeof value === "string"
            ? value
            : typeof value === "object" && value !== null && "profileId" in value
              ? (value as { profileId?: unknown }).profileId
              : undefined;
        return typeof profileId === "string" ? { ...input, profileId } : input;
      },
    },
    async execute(context, input) {
      const profileId = resolveProfileId(context, input, dependencies.profiles);
      if (!profileId) {
        throw new Error("尚未选择个人信息。");
      }
      await dependencies.profiles.get(profileId);
      const source = await dependencies.sourceReader.read(input.jd, {
        mode: input.sourceMode,
        ...(context.signal === undefined ? {} : { signal: context.signal }),
      });
      const analyzer = dependencies.analyzer;
      let analysis = input.analysis;
      if (!analysis) {
        if (!analyzer) {
          throw new Error("当前未加载可用于分析 JD 的模型。");
        }
        analysis = await analyzer.analyze(
          source.text,
          context.signal === undefined ? {} : { signal: context.signal },
        );
      }
      const created = await dependencies.jobs.create({
        profileId,
        jdMarkdown: source.text,
        analysis,
      });
      const summary = formatJobSummary(created.job);
      let session: SessionRecord | undefined;
      try {
        session = await context.sessions.create({
          kind: "job",
          title: `${created.job.company} · ${created.job.role}`,
          profileId,
          jobId: created.job.id,
        });
        const createdAt = now().toISOString();
        session = {
          ...session,
          updatedAt: createdAt,
          turns: [
            {
              id: createId(),
              role: "user",
              content: "已导入 JD。",
              status: "completed",
              createdAt,
            },
            {
              id: createId(),
              role: "assistant",
              content: summary,
              status: "completed",
              createdAt,
            },
          ],
          contents: [
            {
              id: createId(),
              kind: "jd",
              title: `${created.job.company} / ${created.job.role} JD`,
              markdown: created.jdMarkdown,
              createdAt,
            },
          ],
        };
        await context.sessions.save(session);
        if (context.entryPoint === "agent") {
          const owner = await context.sessions.get(context.sessionId);
          await context.sessions.save({
            ...owner,
            title: jobTaskTitle(owner, created.job.company, created.job.role),
            profileId,
            jobId: created.job.id,
            updatedAt: createdAt,
            contents: [
              ...owner.contents,
              {
                id: `jd-${created.job.id}`,
                kind: "jd",
                title: `${created.job.company} / ${created.job.role} JD`,
                markdown: created.jdMarkdown,
                createdAt,
              },
            ],
          });
        }
      } catch (error) {
        if (session) {
          await removeCreatedSession(context, session.id);
        }
        await dependencies.jobs.remove(created.job.id);
        throw error;
      }
      return { ...created, session, summary };
    },
    present(result) {
      return {
        kind: "job-created",
        message: `已创建 ${result.job.company} / ${result.job.role}\n${result.summary}\nJD 已保存至 ${result.absolutePath}`,
        job: result.job,
        session: result.session,
        summary: result.summary,
        jdPath: result.absolutePath,
      };
    },
  };
}

export type { JobCreateInput, JobCreateOutput };
