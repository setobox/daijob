#!/usr/bin/env node

import { defineCommand, runMain } from "citty";
import { render, renderToString } from "ink";
import { createElement } from "react";
import { createApplicationRuntime } from "./bootstrap.js";
import { createRootCommand } from "./cli-command.js";
import { LlmConfigError, loadLlmConfig } from "./config.js";
import { DataStoreError } from "./storage/index.js";
import type { ToolExecutionResult } from "./tools/index.js";
import { App } from "./tui/app.js";

function printToolResult(result: ToolExecutionResult): void {
  if (result.status === "completed") {
    process.stdout.write(`${result.presentation.message}\n`);
    return;
  }

  if (result.status === "interaction-required") {
    const nextStep =
      result.interaction.kind === "form"
        ? "补充缺少的参数后重新执行命令，并附加上面的 --tool-call-id。"
        : "确认后请重新执行命令，并附加 --confirm 与上面的 --tool-call-id。";
    process.stdout.write(
      [result.interaction.message, `toolCallId: ${result.toolCallId}`, nextStep, ""].join("\n"),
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
}): Promise<void> {
  try {
    const runtime = await createApplicationRuntime();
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
      process.stderr.write(`${error.message}\n`);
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
  },
  run: ({ args }) =>
    executeShellTool({
      toolId: "agent.start",
      toolInput: { title: args.title },
      approved: true,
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
      const runtime = await createApplicationRuntime(loadLlmConfig());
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
        console.error(`\n${error.message}\n`);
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
  delete: deleteCommand,
});

void runMain(main);
