import { basename } from "node:path";
import { z } from "zod";
import type {
  MultiSelectInteraction,
  SessionContentBlock,
  SessionRecord,
} from "../domain/index.js";
import {
  contentKindLabels,
  sortExportContents,
  type ContentExportService,
} from "../exports/index.js";
import type { JobService } from "../jobs/index.js";
import type { ToolContext, ToolDefinition } from "./types.js";

export const contentExportInputSchema = z.strictObject({
  mode: z.enum(["latest", "selection"]).default("selection"),
  contentIds: z.array(z.string().trim().min(1)).min(1).optional(),
  fileName: z.string().trim().min(1).optional(),
});

export type ContentExportInput = z.infer<typeof contentExportInputSchema>;

export interface ContentExportOutput {
  absolutePath: string;
  relativePath: string;
  markdown: string;
  contentCount: number;
}

export interface ContentExportToolDependencies {
  exports: ContentExportService;
  jobs: JobService;
  now?: () => Date;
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

function ownerSession(context: ToolContext): SessionRecord | undefined {
  return context.sessionSnapshot.find((session) => session.id === context.sessionId);
}

function selectedContents(
  session: SessionRecord,
  input: ContentExportInput,
): SessionContentBlock[] {
  const ids = new Set(input.contentIds ?? []);
  return sortExportContents(session.contents.filter((content) => ids.has(content.id)));
}

function latestContent(session: SessionRecord): SessionContentBlock | undefined {
  return session.contents.at(-1);
}

async function jobIdentity(
  session: SessionRecord,
  jobs: JobService,
): Promise<{ company: string; role: string } | undefined> {
  if (session.jobId) {
    const job = await jobs.get(session.jobId);
    return { company: job.company, role: job.role };
  }

  for (const invocation of session.toolInvocations.toReversed()) {
    if (invocation.status !== "completed" || invocation.toolId !== "job.create") {
      continue;
    }
    const output = invocation.output;
    if (typeof output !== "object" || output === null || !("presentation" in output)) {
      continue;
    }
    const presentation = output.presentation;
    if (
      typeof presentation === "object" &&
      presentation !== null &&
      "kind" in presentation &&
      presentation.kind === "job-created" &&
      "job" in presentation &&
      typeof presentation.job === "object" &&
      presentation.job !== null &&
      "company" in presentation.job &&
      "role" in presentation.job &&
      typeof presentation.job.company === "string" &&
      typeof presentation.job.role === "string"
    ) {
      return { company: presentation.job.company, role: presentation.job.role };
    }
  }
  return undefined;
}

function interactionLabel(content: SessionContentBlock): string {
  return content.title === contentKindLabels[content.kind]
    ? content.title
    : `${contentKindLabels[content.kind]} · ${content.title}`;
}

export function createContentExportTool(
  dependencies: ContentExportToolDependencies,
): ToolDefinition<ContentExportInput, ContentExportOutput> {
  return {
    id: "content.export",
    title: "导出 Markdown",
    description:
      "把当前会话已有的完成内容保存为 Markdown。用户明确要求保存当前会话时使用 selection；不要代替应用自动触发 latest。",
    inputSchema: contentExportInputSchema,
    expose: { shell: true, slash: true, agent: true },
    executionPolicy: "interactive",
    checkAvailability(context, input) {
      const session = ownerSession(context);
      if (!session || session.contents.length === 0) {
        return {
          available: false,
          reason: "当前会话没有可导出的完成内容。",
          suggestion: "请先生成沟通话术、自我介绍、面试准备或简历等完成内容。",
        };
      }
      if (
        (context.entryPoint !== "agent" || context.interactionResolved === true) &&
        input.contentIds?.some((id) => !session.contents.some((content) => content.id === id))
      ) {
        return { available: false, reason: "所选导出内容已不存在，请重新选择。" };
      }
      return { available: true };
    },
    interaction: {
      isRequired(context, input) {
        return input.mode === "latest"
          ? context.interactionResolved !== true
          : context.entryPoint === "agent"
            ? true
            : input.contentIds === undefined;
      },
      create(context, input, toolCallId) {
        const session = ownerSession(context)!;
        const createdAt = (dependencies.now ?? (() => new Date()))().toISOString();
        if (input.mode === "latest") {
          const content =
            input.contentIds?.length === 1
              ? session.contents.find((candidate) => candidate.id === input.contentIds?.[0])
              : latestContent(session);
          return {
            id: `${toolCallId}-confirm`,
            toolCallId,
            kind: "confirm",
            title: `保存${content ? contentKindLabels[content.kind] : "结果"}`,
            message: `已为您生成${content ? contentKindLabels[content.kind] : "结果"}，需要保存吗？`,
            createdAt,
            confirmLabel: "保存",
            cancelLabel: "暂不保存",
          };
        }
        return {
          id: `${toolCallId}-contents`,
          toolCallId,
          kind: "multi-select",
          title: "选择导出内容",
          message: "请选择要合并保存到 Markdown 的内容。",
          createdAt,
          options: sortExportContents(session.contents).map((content) => ({
            id: content.id,
            label: interactionLabel(content),
          })),
          initialOptionIds: [],
          minimumSelections: 1,
        } satisfies MultiSelectInteraction;
      },
      resolve(input, value, interaction) {
        if (interaction.kind === "multi-select" && Array.isArray(value)) {
          return { ...input, contentIds: value };
        }
        return input;
      },
    },
    async execute(context, input) {
      const session = await context.sessions.get(context.sessionId);
      const contents = selectedContents(session, input);
      if (contents.length === 0) {
        throw new Error("没有选择可导出的内容，未创建文件。");
      }
      const identity = await jobIdentity(session, dependencies.jobs);
      const base = identity
        ? `${safeFilePart(identity.company, "公司")}-${safeFilePart(identity.role, "岗位")}`
        : safeFilePart(session.title, "会话");
      const single = contents.length === 1;
      const defaultStem = single
        ? `${base}-${contentKindLabels[contents[0]!.kind]}`
        : `${base}-会话资料`;
      const requestedStem = input.fileName
        ? safeFilePart(basename(input.fileName, ".md"), defaultStem)
        : defaultStem;
      const title = single ? contents[0]!.title : `${base.replaceAll("-", " / ")} 会话资料`;
      const document = await dependencies.exports.create({
        fileStem: requestedStem,
        title,
        contents,
      });
      return { ...document, contentCount: contents.length };
    },
    present(result) {
      return {
        kind: "content-exported",
        message: `已保存至 ${result.absolutePath}`,
        markdownPath: result.absolutePath,
        contentCount: result.contentCount,
      };
    },
  };
}
