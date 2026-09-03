#!/usr/bin/env node

import { defineCommand, runMain } from "citty";
import { render, renderToString } from "ink";
import { createElement } from "react";
import { createApplicationRuntime } from "./bootstrap.js";
import { createRootCommand } from "./cli-command.js";
import { LlmConfigError, loadLlmConfig } from "./config.js";
import { DataStoreError, dataStoreErrorToUserMessage, discoverDataRoots } from "./storage/index.js";
import type { ToolExecutionResult } from "./tools/index.js";
import { App } from "./tui/app.js";
import { DataRootChoiceSummary, StartupApp } from "./tui/startup-app.js";

function printToolResult(result: ToolExecutionResult): void {
  if (result.status === "completed") {
    process.stdout.write(`${result.presentation.message}\n`);
    return;
  }

  if (result.status === "interaction-required") {
    const nextStep =
      result.interaction.kind === "form"
        ? result.interaction.title === "确认个人信息"
          ? "检查或修改后重新执行 add --confirm，并附加上面的 --tool-call-id；修改时可使用 --name、--role 和 --markdown。"
          : "补充缺少的参数后重新执行命令，并附加上面的 --tool-call-id。"
        : result.interaction.kind === "select"
          ? "请在 TUI 中选择，或根据上面的 ID 使用相应 --profile、--job 或 --file 参数重新执行命令。"
          : result.interaction.kind === "multi-select"
            ? "选择后请重新执行 export --content <逗号分隔的内容 ID>，并附加上面的 --tool-call-id。"
            : "确认后请重新执行命令，并附加 --confirm 与上面的 --tool-call-id。";
    const formDetails =
      result.interaction.kind === "form"
        ? result.interaction.fields.flatMap((field) => [
            "",
            `${field.label}：`,
            field.initialValue ?? "",
          ])
        : [];
    const selectionDetails =
      result.interaction.kind === "select" || result.interaction.kind === "multi-select"
        ? result.interaction.options.flatMap((option) => [
            "",
            `${option.label}：${option.id}`,
            ...(option.description ? [option.description] : []),
          ])
        : [];
    process.stdout.write(
      [
        result.interaction.message,
        ...formDetails,
        ...selectionDetails,
        "",
        `toolCallId: ${result.toolCallId}`,
        nextStep,
        "",
      ].join("\n"),
    );
    return;
  }

  const message =
    result.status === "unavailable"
      ? [result.reason, result.suggestion].filter(Boolean).join("\n")
      : result.message;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

async function executeShellTool(input: {
  toolId: string;
  toolInput: unknown;
  approved?: boolean;
  toolCallId?: string;
  requiresLlm?: boolean;
}): Promise<void> {
  try {
    const runtime = await createApplicationRuntime(input.requiresLlm ? loadLlmConfig() : undefined);
    const result = await runtime.executeCommand({
      entryPoint: "shell",
      sessionId: runtime.initialSessionId,
      toolId: input.toolId,
      input: input.toolInput,
      ...(input.approved === undefined ? {} : { approved: input.approved }),
      ...(input.toolCallId === undefined ? {} : { toolCallId: input.toolCallId }),
    });
    printToolResult(result);
  } catch (error) {
    if (error instanceof DataStoreError) {
      process.stderr.write(`${dataStoreErrorToUserMessage(error)}\n`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

const helpCommand = defineCommand({
  meta: { name: "help", description: "展示 daijob 命令帮助" },
  run: () => executeShellTool({ toolId: "help", toolInput: {}, approved: true }),
});

const listCommand = defineCommand({
  meta: { name: "list", description: "列出本地会话" },
  run: () => executeShellTool({ toolId: "session.list", toolInput: {}, approved: true }),
});

const agentCommand = defineCommand({
  meta: { name: "agent", description: "创建通用 Agent 会话" },
  args: {
    title: {
      type: "positional",
      description: "会话标题",
      required: false,
    },
    profile: {
      type: "string",
      description: "使用指定的 Profile ID",
    },
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "agent.start",
      toolInput: { title: args.title, profileId: args.profile },
      approved: true,
    }),
});

const addCommand = defineCommand({
  meta: { name: "add", description: "导入简历并创建个人信息" },
  args: {
    resumePath: {
      type: "positional",
      description: "本地 MD、TXT、PDF 或 DOCX 简历路径",
      required: false,
    },
    confirm: {
      type: "boolean",
      description: "确认使用整理后的个人信息",
      default: false,
    },
    name: { type: "string", description: "修改姓名" },
    role: { type: "string", description: "修改目标岗位" },
    markdown: { type: "string", description: "修改完整个人信息 Markdown" },
    "tool-call-id": {
      type: "string",
      description: "首次整理返回的 toolCallId",
    },
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "profile.add",
      toolInput: {
        resumePath: args.resumePath,
        formValues: {
          name: args.name,
          targetRole: args.role,
          markdown: args.markdown,
        },
      },
      approved: args.confirm,
      requiresLlm: !args.confirm && Boolean(args.resumePath),
      ...(args["tool-call-id"] === undefined ? {} : { toolCallId: args["tool-call-id"] }),
    }),
});

const refreshCommand = defineCommand({
  meta: { name: "refresh", description: "重新读取个人信息 Markdown" },
  args: {
    profileId: {
      type: "positional",
      description: "Profile ID；省略时使用当前选择",
      required: false,
    },
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "profile.refresh",
      toolInput: { profileId: args.profileId },
      approved: true,
    }),
});

const jobCommand = defineCommand({
  meta: { name: "job", description: "读取 JD 并创建 Job 会话" },
  args: {
    jd: {
      type: "positional",
      description: "JD 本地文件路径或直接文本；直接文本包含空格时请使用引号",
      required: false,
    },
    file: { type: "boolean", description: "将参数强制视为本地文件路径", default: false },
    text: { type: "boolean", description: "将参数强制视为直接 JD 文本", default: false },
    profile: { type: "string", description: "使用指定的 Profile ID" },
    "tool-call-id": {
      type: "string",
      description: "待处理 Profile 选择返回的 toolCallId",
    },
  },
  run: ({ args }) => {
    if (args.file && args.text) {
      throw new Error("--file 与 --text 不能同时使用。");
    }
    return executeShellTool({
      toolId: "job.create",
      toolInput: {
        jd: args.jd,
        profileId: args.profile,
        sourceMode: args.file ? "file" : args.text ? "text" : "auto",
      },
      approved: Boolean(args["tool-call-id"] && args.profile),
      requiresLlm: Boolean(args.jd),
      ...(args["tool-call-id"] === undefined ? {} : { toolCallId: args["tool-call-id"] }),
    });
  },
});

const resumeCommand = defineCommand({
  meta: { name: "resume", description: "生成或修改 Markdown 简历" },
  args: {
    action: {
      type: "positional",
      description: "generate 或 edit",
      required: true,
    },
    file: { type: "string", description: "要修改的 .daijob/resumes 内文件名" },
    instructions: { type: "string", description: "简历修改要求" },
    profile: { type: "string", description: "使用指定的 Profile ID" },
    job: { type: "string", description: "使用指定的 Job ID" },
    general: { type: "boolean", description: "生成通用简历", default: false },
    "tool-call-id": { type: "string", description: "待处理交互返回的 toolCallId" },
  },
  run: ({ args }) => {
    const action = String(args.action).toLowerCase();
    if (action !== "generate" && action !== "edit") {
      throw new Error("resume 仅支持 generate 或 edit。");
    }
    return executeShellTool({
      toolId: action === "generate" ? "resume.generate" : "resume.edit",
      toolInput:
        action === "generate"
          ? {
              mode: args.general ? "general" : "auto",
              profileId: args.profile,
              jobId: args.job,
            }
          : {
              resumeFile: args.file,
              instructions: args.instructions,
              profileId: args.profile,
              jobId: args.job,
            },
      approved: Boolean(args["tool-call-id"]),
      requiresLlm: true,
      ...(args["tool-call-id"] === undefined ? {} : { toolCallId: args["tool-call-id"] }),
    });
  },
});

const exportCommand = defineCommand({
  meta: { name: "export", description: "选择并导出当前会话完成内容" },
  args: {
    fileName: {
      type: "positional",
      description: "可选的 Markdown 文件名；文件仍保存到 .daijob/exports",
      required: false,
    },
    content: {
      type: "string",
      description: "逗号分隔的内容 ID；省略时进入选择",
    },
    "tool-call-id": { type: "string", description: "待处理多选返回的 toolCallId" },
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "content.export",
      toolInput: {
        mode: "selection",
        fileName: args.fileName,
        contentIds: args.content
          ?.split(",")
          .map((value) => value.trim())
          .filter(Boolean),
      },
      approved: Boolean(args["tool-call-id"] && args.content),
      ...(args["tool-call-id"] === undefined ? {} : { toolCallId: args["tool-call-id"] }),
    }),
});

const deleteCommand = defineCommand({
  meta: { name: "delete", description: "删除一条会话（必须确认）" },
  args: {
    sessionId: {
      type: "positional",
      description: "会话 ID",
      required: false,
    },
    confirm: {
      type: "boolean",
      description: "确认删除",
      default: false,
    },
    "tool-call-id": {
      type: "string",
      description: "首次确认返回的 toolCallId",
    },
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "session.delete",
      toolInput: { sessionId: args.sessionId },
      approved: args.confirm,
      ...(args["tool-call-id"] === undefined ? {} : { toolCallId: args["tool-call-id"] }),
    }),
});

const tuiCommand = defineCommand({
  meta: {
    name: "tui",
    description: "启动交互式终端界面",
    hidden: true,
  },
  async run() {
    try {
      const selection = await discoverDataRoots();
      if (selection.kind !== "automatic") {
        if (!process.stdin.isTTY || !process.stdout.isTTY) {
          process.stdout.write(
            `${renderToString(createElement(DataRootChoiceSummary, { selection }), {
              columns: process.stdout.columns ?? 80,
            })}\n`,
          );
          process.exitCode = 1;
          return;
        }
        const { waitUntilExit } = render(
          createElement(StartupApp, {
            selection,
            loadRuntime: (candidate) =>
              createApplicationRuntime(loadLlmConfig(), { dataRootPath: candidate.path }),
          }),
          { alternateScreen: true, exitOnCtrlC: false },
        );
        await waitUntilExit();
        return;
      }

      const runtime = await createApplicationRuntime(loadLlmConfig(), {
        dataRootPath: selection.candidate.path,
      });
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        const output = renderToString(
          createElement(App, {
            ...runtime,
            viewport: {
              columns: process.stdout.columns ?? 80,
              rows: process.stdout.rows ?? 24,
            },
          }),
        );
        process.stdout.write(`${output}\n`);
        return;
      }

      const { waitUntilExit } = render(createElement(App, runtime), {
        alternateScreen: true,
        exitOnCtrlC: false,
      });
      await waitUntilExit();
    } catch (error) {
      if (error instanceof LlmConfigError || error instanceof DataStoreError) {
        console.error(
          `\n${error instanceof DataStoreError ? dataStoreErrorToUserMessage(error) : error.message}\n`,
        );
        process.exitCode = 1;
        return;
      }

      throw error;
    }
  },
});

const main = createRootCommand({
  tui: tuiCommand,
  help: helpCommand,
  list: listCommand,
  agent: agentCommand,
  add: addCommand,
  refresh: refreshCommand,
  job: jobCommand,
  resume: resumeCommand,
  export: exportCommand,
  delete: deleteCommand,
});

void runMain(main);
