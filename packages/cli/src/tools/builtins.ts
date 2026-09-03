import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { SelectInteraction, SessionRecord } from "../domain/index.js";
import type { ProfileService } from "../profiles/index.js";
import { ToolRegistry } from "./registry.js";
import type { ToolDefinition } from "./types.js";
import { createProfileTools, type ProfileToolDependencies } from "./profile-tools.js";
import { createJobTool, type JobToolDependencies } from "./job-tools.js";
import { createResumeTools, type ResumeToolDependencies } from "./resume-tools.js";
import {
  createContentExportTool,
  type ContentExportToolDependencies,
} from "./content-export-tool.js";

const emptyInputSchema = z.strictObject({});
const agentStartInputSchema = z.strictObject({
  title: z.string().trim().min(1).default("通用 Agent"),
  profileId: z.string().trim().min(1).optional(),
});
const sessionDeleteInputSchema = z.strictObject({
  sessionId: z.string().trim().min(1),
});

const helpTool: ToolDefinition<z.infer<typeof emptyInputSchema>, { message: string }> = {
  id: "help",
  title: "查看帮助",
  description: "展示当前 CLI 支持的命令与快捷操作。",
  inputSchema: emptyInputSchema,
  expose: { shell: true, slash: true, agent: true },
  checkAvailability: () => ({ available: true }),
  async execute(context) {
    const owner = context.sessionSnapshot.find((session) => session.id === context.sessionId);
    const profileSession = context.sessionSnapshot.find(
      (session) => session.kind === "profile" && session.profileId === owner?.profileId,
    );
    const jobSession = context.sessionSnapshot.find(
      (session) => session.kind === "job" && session.jobId === owner?.jobId,
    );
    return {
      message: [
        "当前上下文：",
        `Profile：${profileSession?.title ?? owner?.profileId ?? "未选择"}`,
        `Job：${jobSession?.title ?? owner?.jobId ?? "未选择"}`,
        "",
        "可用命令：",
        "/help — 查看帮助",
        "/list — 返回会话列表",
        "/agent [标题] — 新建通用 Agent 会话",
        "/add <简历路径> — 导入并确认个人信息",
        "/refresh [Profile ID] — 刷新个人信息 Markdown",
        "/job <JD 文件或文本> — 创建 Job 会话",
        "/resume generate|edit — 生成或修改 Markdown 简历",
        "/export [文件名] — 选择并导出当前会话完成内容",
        "/delete [会话 ID] — 删除会话（必须确认）",
        "",
        "快捷键：↑↓ 选择，Enter/→ 确认，← 返回，Space 多选，PageUp/PageDown 滚动。",
        "Esc、Ctrl+C、Ctrl+X 均需在两秒内按两次，分别用于返回、退出和删除。",
      ].join("\n"),
    };
  },
  present(result) {
    return { kind: "message", message: result.message };
  },
};

const sessionListTool: ToolDefinition<
  z.infer<typeof emptyInputSchema>,
  { sessions: SessionRecord[] }
> = {
  id: "session.list",
  title: "查看会话",
  description: "列出本地保存的会话。",
  inputSchema: emptyInputSchema,
  expose: { shell: true, slash: true, agent: true },
  checkAvailability: () => ({ available: true }),
  async execute(context) {
    return { sessions: await context.sessions.list() };
  },
  present(result) {
    const message =
      result.sessions.length === 0
        ? "暂无会话。"
        : result.sessions
            .map((session, index) => `${index + 1}. ${session.title}  (${session.id})`)
            .join("\n");
    return { kind: "session-list", message, sessions: result.sessions };
  },
};

function createAgentStartTool(
  profiles?: ProfileService,
): ToolDefinition<
  z.infer<typeof agentStartInputSchema>,
  { session: SessionRecord; profileLabel?: string }
> {
  function profileId(
    context: Parameters<ToolDefinition<unknown, unknown>["execute"]>[0],
    input: z.infer<typeof agentStartInputSchema>,
  ) {
    const owner = context.sessionSnapshot.find((session) => session.id === context.sessionId);
    return input.profileId ?? owner?.profileId ?? profiles?.currentProfileId;
  }

  return {
    id: "agent.start",
    title: "新建 Agent 会话",
    description: "选择或沿用个人信息后，创建一个可继续对话的通用 Agent 会话。",
    inputSchema: agentStartInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: profiles ? "interactive" : "auto",
    async checkAvailability() {
      return !profiles || (await profiles.list()).length > 0
        ? { available: true }
        : {
            available: false,
            reason: "尚未创建个人信息。",
            suggestion: "请先执行 /add 导入简历并确认个人信息。",
          };
    },
    ...(profiles
      ? {
          interaction: {
            isRequired(context, input) {
              return profileId(context, input) === undefined;
            },
            async create(_context, _input, toolCallId) {
              const candidates = await profiles.list();
              return {
                id: `${toolCallId}-profile`,
                toolCallId,
                kind: "select",
                title: "选择个人信息",
                message: "请选择通用 Agent 使用的个人信息。",
                createdAt: new Date().toISOString(),
                options: candidates.map((profile) => ({
                  id: profile.id,
                  label: `${profile.name} / ${profile.targetRole}`,
                })),
              } satisfies SelectInteraction;
            },
            resolve(input, value) {
              return typeof value === "string" ? { ...input, profileId: value } : input;
            },
          },
        }
      : {}),
    async execute(context, input) {
      const selectedProfileId = profileId(context, input);
      const profile = selectedProfileId ? await profiles?.get(selectedProfileId) : undefined;
      if (profiles && !selectedProfileId) {
        throw new Error("尚未选择个人信息。请先执行 /add 或从列表选择 Profile。");
      }
      let session = await context.sessions.create({
        kind: "agent",
        title: input.title,
        ...(selectedProfileId === undefined ? {} : { profileId: selectedProfileId }),
      });
      if (profile) {
        const createdAt = new Date().toISOString();
        session = {
          ...session,
          updatedAt: createdAt,
          turns: [
            {
              id: randomUUID(),
              role: "assistant",
              content: `已选择个人信息：${profile.name} / ${profile.targetRole}。你想查看 JD、准备沟通话术、修改简历，还是生成自我介绍？`,
              status: "completed",
              createdAt,
            },
          ],
        };
        await context.sessions.save(session);
      }
      return {
        session,
        ...(profile === undefined
          ? {}
          : { profileLabel: `${profile.name} / ${profile.targetRole}` }),
      };
    },
    present(result) {
      return {
        kind: "session-opened",
        message: result.profileLabel
          ? `已创建会话并使用 ${result.profileLabel}。请告诉我你想完成什么。`
          : `已创建会话：${result.session.title}`,
        session: result.session,
      };
    },
  };
}

const sessionDeleteTool: ToolDefinition<
  z.infer<typeof sessionDeleteInputSchema>,
  { sessionId: string }
> = {
  id: "session.delete",
  title: "删除会话",
  description: "删除一条会话记录，已导出的文件不受影响。",
  inputSchema: sessionDeleteInputSchema,
  expose: { shell: true, slash: true, agent: false },
  executionPolicy: "confirm",
  confirmation(context, input) {
    const session = context.sessionSnapshot.find((candidate) => candidate.id === input.sessionId);
    return {
      title: "删除会话",
      message: `确认删除会话“${session?.title ?? input.sessionId}”吗？此操作不会删除已导出的文件。`,
      confirmLabel: "删除",
      cancelLabel: "保留",
    };
  },
  checkAvailability(context, input) {
    return context.sessionSnapshot.some((session) => session.id === input.sessionId)
      ? { available: true }
      : {
          available: false,
          reason: `找不到会话：${input.sessionId}`,
          suggestion: "请执行 /list 获取当前会话 ID。",
        };
  },
  async execute(context, input) {
    await context.sessions.delete(input.sessionId);
    return { sessionId: input.sessionId };
  },
  present(result) {
    return {
      kind: "session-deleted",
      message: "会话已删除，已导出的文件保持不变。",
      sessionId: result.sessionId,
    };
  },
};

export function createBuiltinToolRegistry(
  profileDependencies?: ProfileToolDependencies,
  jobDependencies?: JobToolDependencies,
  resumeDependencies?: ResumeToolDependencies,
  contentExportDependencies?: ContentExportToolDependencies,
): ToolRegistry {
  const registry = new ToolRegistry()
    .register(helpTool)
    .register(sessionListTool)
    .register(createAgentStartTool(profileDependencies?.profiles))
    .register(sessionDeleteTool);
  if (profileDependencies) {
    const [addProfile, refreshProfile] = createProfileTools(profileDependencies);
    registry.register(addProfile).register(refreshProfile);
  }
  if (jobDependencies) {
    registry.register(createJobTool(jobDependencies));
  }
  if (resumeDependencies) {
    const [generateResume, editResume] = createResumeTools(resumeDependencies);
    registry.register(generateResume).register(editResume);
  }
  if (contentExportDependencies) {
    registry.register(createContentExportTool(contentExportDependencies));
  }
  return registry;
}
