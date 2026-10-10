#!/usr/bin/env node

import { defineCommand } from "citty";
import { render, renderToString } from "ink";
import { createElement } from "react";
import { createApplicationRuntime } from "./bootstrap.js";
import { createRootCommand } from "./cli-command.js";
import { CliInputError } from "./cli-errors.js";
import { runCli } from "./cli-runner.js";
import { DataStoreError, dataStoreErrorToUserMessage, discoverDataRoots } from "./storage/index.js";
import type { ToolExecutionResult } from "./tools/index.js";
import { App } from "./tui/app.js";
import { ShellInteraction } from "./tui/shell-interaction.js";
import type { PendingInteraction } from "./domain/index.js";
import { ProviderWizard } from "./tui/provider-wizard.js";
import { DataRootChoiceSummary, StartupApp } from "./tui/startup-app.js";

function printToolResult(result: ToolExecutionResult): void {
  if (result.status === "completed") {
    process.stdout.write(`${result.presentation.message}\n`);
    return;
  }

  if (result.status === "interaction-required") {
    const fields =
      result.interaction.kind === "form"
        ? result.interaction.fields
            .filter((field) => field.required && !field.initialValue)
            .map((field) => field.label)
        : [];
    process.stderr.write(
      `${fields.length ? `缺少必要参数：${fields.join("、")}。` : result.interaction.message}\n此操作需要人工确认或选择。请进入 daijob 完成，或执行对应命令 --help 查看参数。\n`,
    );
    process.exitCode = 1;
    return;
  }

  const message =
    result.status === "unavailable"
      ? [result.reason, result.suggestion].filter(Boolean).join("\n")
      : result.message;
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

async function promptInteraction(interaction: PendingInteraction): Promise<unknown> {
  return new Promise((resolve) => {
    const view = render(
      createElement(ShellInteraction, {
        interaction,
        onComplete(value) {
          view.unmount();
          resolve(value);
        },
      }),
      { exitOnCtrlC: false },
    );
  });
}

async function executeShellTool(input: {
  toolId: string;
  toolInput: unknown;
  approved?: boolean;
  toolCallId?: string;
}): Promise<void> {
  if (input.toolId === "provider.manage" && (!process.stdin.isTTY || !process.stdout.isTTY)) {
    process.stderr.write(
      "请在交互式终端运行 daijob provider，或进入 daijob 后输入 /provider 管理模型配置。\n",
    );
    process.exitCode = 1;
    return;
  }
  const required: Record<string, { field: string; usage: string }> = {
    "session.delete": { field: "sessionId", usage: "daijob delete <sessionId>" },
    "profile.add": { field: "resumePath", usage: "daijob add <简历路径>" },
    "job.create": { field: "jd", usage: "daijob job <JD 文件或文本>" },
  };
  const operand = required[input.toolId];
  if ((!process.stdin.isTTY || !process.stdout.isTTY) && operand && !input.toolCallId) {
    const value =
      typeof input.toolInput === "object" && input.toolInput !== null
        ? (Reflect.get(input.toolInput, operand.field) as unknown)
        : undefined;
    if (typeof value !== "string" || !value.trim()) {
      throw new CliInputError(`缺少必要参数 <${operand.field}>。\n用法：${operand.usage}`);
    }
  }
  try {
    const runtime = await createApplicationRuntime();
    const interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY);
    const isLocal = ["help", "session.list", "provider.manage"].includes(input.toolId);
    let toolInput = input.toolInput;
    let target: string | undefined;
    if (
      input.toolId === "session.delete" &&
      typeof toolInput === "object" &&
      toolInput !== null &&
      "sessionId" in toolInput
    ) {
      target = typeof toolInput.sessionId === "string" ? toolInput.sessionId : undefined;
      if (!target && interactive) {
        if (runtime.initialSessions.length === 0) {
          process.stdout.write("暂无可删除的记录。\n");
          return;
        }
        const value = await promptInteraction({
          id: "delete-select",
          toolCallId: "delete-select",
          kind: "select",
          title: "删除记录",
          message: "选择要删除的记录：",
          createdAt: new Date().toISOString(),
          options: runtime.initialSessions.map((session) => ({
            id: session.id,
            label: session.title,
          })),
        });
        if (typeof value !== "string") return;
        target = value;
        toolInput = { sessionId: target };
      }
    }
    if (target && !runtime.initialSessions.some((session) => session.id === target)) {
      throw new CliInputError("找不到目标记录。请执行 daijob list 查看现有记录。");
    }
    const resumedOwner = input.toolCallId
      ? runtime.initialSessions.find((session) =>
          session.toolInvocations.some((invocation) => invocation.toolCallId === input.toolCallId),
        )
      : undefined;
    const ownerSessionId =
      resumedOwner?.id ??
      target ??
      (runtime.initialSessionId ||
        (isLocal ? "" : ((await runtime.createConversation?.())?.id ?? "")));
    let result = await runtime.executeCommand({
      entryPoint: "shell",
      sessionId: ownerSessionId,
      toolId: input.toolId,
      input: toolInput,
      ...(input.approved === undefined ? {} : { approved: input.approved }),
      ...(input.toolCallId === undefined ? {} : { toolCallId: input.toolCallId }),
    });
    while (interactive && result.status === "interaction-required") {
      const value = await promptInteraction(result.interaction);
      result = await runtime.resolveInteraction({
        sessionId: ownerSessionId,
        interactionId: result.interaction.id,
        value,
      });
    }
    if (
      result.status === "completed" &&
      result.presentation.kind === "provider-open" &&
      runtime.providers
    ) {
      let saved = false;
      const view = render(
        createElement(ProviderWizard, {
          service: runtime.providers,
          onClose(value) {
            saved = value;
            view.unmount();
          },
        }),
        { exitOnCtrlC: false },
      );
      await view.waitUntilExit();
      process.stdout.write(saved ? "配置已保存并启用。\n" : "已取消配置。\n");
    } else printToolResult(result);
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

const providerCommand = defineCommand({
  meta: { name: "provider", description: "引导式管理模型配置" },
  run: () => executeShellTool({ toolId: "provider.manage", toolInput: {}, approved: true }),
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
      throw new CliInputError("--file 与 --text 不能同时使用。");
    }
    return executeShellTool({
      toolId: "job.create",
      toolInput: {
        jd: args.jd,
        profileId: args.profile,
        sourceMode: args.file ? "file" : args.text ? "text" : "auto",
      },
      approved: Boolean(args["tool-call-id"] && args.profile),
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
      throw new CliInputError("resume 仅支持 generate 或 edit。");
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
    const selection = await discoverDataRoots();
    if (process.stdin.isTTY && process.stdout.isTTY) {
      const { waitUntilExit } = render(
        createElement(StartupApp, {
          selection,
          loadRuntime: (candidate) =>
            createApplicationRuntime(undefined, { dataRootPath: candidate.path }),
        }),
        { alternateScreen: true, exitOnCtrlC: false },
      );
      await waitUntilExit();
      return;
    }
    if (selection.kind !== "automatic") {
      process.stdout.write(
        `${renderToString(createElement(DataRootChoiceSummary, { selection }), {
          columns: process.stdout.columns ?? 80,
        })}\n`,
      );
      process.exitCode = 1;
      return;
    }

    const runtime = await createApplicationRuntime(undefined, {
      dataRootPath: selection.candidate.path,
    });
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
  },
});

const main = createRootCommand({
  provider: providerCommand,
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

const exitCode = await runCli(main, { rawArgs: process.argv.slice(2) });
if (exitCode !== 0) {
  process.exitCode = exitCode;
}
