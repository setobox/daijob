import type { JSONValue, Model, ModelMessage, ModelToolDefinition } from "@daijob/model";
import type { AgentEvent } from "./events.js";

export type AgentToolExecutionResult =
  | {
      status: "completed";
      output: unknown;
      presentation: { message: string };
    }
  | { status: "interaction-required"; interaction: unknown }
  | { status: "unavailable"; reason: string; suggestion?: string }
  | { status: "failed" | "rejected" | "cancelled"; message: string };

export interface AgentTool {
  id: string;
  modelName: string;
  title: string;
  description: string;
  inputSchema: ModelToolDefinition["inputSchema"];
  slashCommand?: string;
  execute(input: {
    toolCallId: string;
    input: unknown;
    signal?: AbortSignal;
  }): Promise<AgentToolExecutionResult>;
}

export interface AgentRunRequest {
  input: string;
  history: ModelMessage[];
  profileMarkdown: string | undefined;
  jobContext: string | undefined;
  availableTools: readonly AgentTool[];
}

export interface AgentRunOptions {
  signal?: AbortSignal;
  requestInteraction?: (request: {
    toolCallId: string;
    interaction: unknown;
  }) => Promise<AgentToolExecutionResult>;
}

export interface Agent {
  run(request: AgentRunRequest, options?: AgentRunOptions): AsyncIterable<AgentEvent>;
}

export interface CreateAgentOptions {
  model: Model;
  systemPrompt?: string;
  maxToolCalls?: number;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

function buildSystemPrompt(
  basePrompt: string | undefined,
  profileMarkdown: string | undefined,
  jobContext: string | undefined,
) {
  const sections = [basePrompt?.trim()];
  if (profileMarkdown?.trim()) {
    sections.push(
      [
        "以下是用户已确认的个人信息。回答时只能使用其中明确记录的事实，不得编造经历：",
        "",
        profileMarkdown.trim(),
      ].join("\n"),
    );
  }
  if (jobContext?.trim()) {
    sections.push(
      [
        "以下是当前 Job 的已确认上下文。回答时应以原始 JD 和结构化信息为准：",
        "",
        jobContext.trim(),
      ].join("\n"),
    );
  }
  return sections.filter((section): section is string => Boolean(section)).join("\n\n");
}

function toolInstructions(tools: readonly AgentTool[]): string | undefined {
  if (tools.length === 0) {
    return undefined;
  }

  return [
    "需要执行操作时，必须调用已提供的工具；不得声称执行了未调用的工具。",
    "工具参数不足时仍可发起调用，应用会安全地向用户补充询问。",
    "完成工具调用后，根据工具结果继续回答用户，不要输出工具名、参数或 JSON。",
  ].join("\n");
}

function slashFallback(tools: readonly AgentTool[]): string {
  const commands = [...new Set(tools.map((candidate) => candidate.slashCommand).filter(Boolean))];
  return commands.length === 0
    ? "当前模型不支持自动执行操作，请使用 /help 查看可用命令。"
    : `当前模型不支持自动执行操作，请改用 ${commands.join("、")}。`;
}

function toJsonValue(value: unknown): JSONValue {
  if (value === undefined) {
    return null;
  }

  try {
    return JSON.parse(JSON.stringify(value)) as JSONValue;
  } catch {
    return null;
  }
}

function assistantToolCallMessage(
  calls: readonly { toolCallId: string; toolName: string; input: unknown }[],
  text: string,
): ModelMessage {
  return {
    role: "assistant",
    content: [
      ...(text ? [{ type: "text" as const, text }] : []),
      ...calls.map((call) => ({
        type: "tool-call" as const,
        toolCallId: call.toolCallId,
        toolName: call.toolName,
        input: toJsonValue(call.input),
      })),
    ],
  };
}

function toolResultMessage(
  toolName: string,
  toolCallId: string,
  result: AgentToolExecutionResult,
): ModelMessage {
  if (result.status === "completed") {
    return {
      role: "tool",
      content: [
        {
          type: "tool-result",
          toolCallId,
          toolName,
          output: {
            type: "json",
            value: toJsonValue({
              output: result.output,
              message: result.presentation.message,
            }),
          },
        },
      ],
    };
  }

  const message =
    result.status === "unavailable"
      ? [result.reason, result.suggestion].filter(Boolean).join("\n")
      : result.status === "interaction-required"
        ? "工具仍在等待用户交互。"
        : result.message;
  return {
    role: "tool",
    content: [
      {
        type: "tool-result",
        toolCallId,
        toolName,
        output:
          result.status === "rejected" || result.status === "cancelled"
            ? { type: "execution-denied", reason: message }
            : { type: "error-text", value: message },
      },
    ],
  };
}

async function* resolveToolExecution(
  tool: AgentTool,
  toolCallId: string,
  input: unknown,
  options: AgentRunOptions | undefined,
): AsyncGenerator<AgentEvent, AgentToolExecutionResult> {
  yield {
    type: "tool.status",
    toolCallId,
    status: "running",
    message: `正在执行：${tool.title}…`,
  };
  let result = await tool.execute({
    toolCallId,
    input,
    ...(options?.signal === undefined ? {} : { signal: options.signal }),
  });

  while (result.status === "interaction-required") {
    yield { type: "interaction.requested", toolCallId, interaction: result.interaction };
    if (!options?.requestInteraction) {
      result = {
        status: "failed",
        message: "当前界面无法完成该工具所需的交互，请使用对应斜杠命令。",
      };
      break;
    }
    result = await options.requestInteraction({
      toolCallId,
      interaction: result.interaction,
    });
    yield {
      type: "interaction.resolved",
      toolCallId,
      outcome:
        result.status === "interaction-required" || result.status === "unavailable"
          ? "failed"
          : result.status,
    };
  }

  yield {
    type: "tool.status",
    toolCallId,
    status: result.status === "completed" ? "completed" : "failed",
    message:
      result.status === "completed"
        ? result.presentation.message
        : result.status === "unavailable"
          ? [result.reason, result.suggestion].filter(Boolean).join("\n")
          : result.message,
    ...(result.status === "completed" ? { presentation: result.presentation } : {}),
  };
  return result;
}

export function createAgent({ model, systemPrompt, maxToolCalls = 8 }: CreateAgentOptions): Agent {
  if (!Number.isInteger(maxToolCalls) || maxToolCalls < 1) {
    throw new Error("maxToolCalls 必须是正整数。");
  }
  let isRunning = false;

  return {
    async *run(request, options) {
      const submittedInput = request.input.trim();

      if (!submittedInput) {
        yield {
          type: "error",
          error: new Error("消息不能为空。"),
        };
        return;
      }

      if (isRunning) {
        yield {
          type: "error",
          error: new Error("智能体正在处理上一条消息，请稍后再试。"),
        };
        return;
      }

      isRunning = true;

      const userMessage: ModelMessage = {
        role: "user",
        content: submittedInput,
      };

      try {
        options?.signal?.throwIfAborted();

        if (request.availableTools.length > 0 && model.supportsToolCalling === false) {
          const message = slashFallback(request.availableTools);
          yield { type: "message.delta", text: message };
          yield { type: "message.completed", text: message };
          return;
        }

        const toolsByName = new Map(request.availableTools.map((tool) => [tool.modelName, tool]));
        const modelTools: ModelToolDefinition[] = request.availableTools.map((tool) => ({
          name: tool.modelName,
          description: tool.description,
          inputSchema: tool.inputSchema,
        }));
        const effectiveSystemPrompt = [
          buildSystemPrompt(systemPrompt, request.profileMarkdown, request.jobContext),
          toolInstructions(request.availableTools),
        ]
          .filter(Boolean)
          .join("\n\n");
        let messages: ModelMessage[] = [...request.history, userMessage];
        let completedText = "";
        let executedToolCalls = 0;
        let disableTools = false;

        while (true) {
          options?.signal?.throwIfAborted();
          const response = model.stream({
            messages,
            ...(effectiveSystemPrompt ? { system: effectiveSystemPrompt } : {}),
            ...(options?.signal === undefined ? {} : { signal: options.signal }),
            ...(!disableTools && modelTools.length > 0 ? { tools: modelTools } : {}),
          });

          if (!response.eventStream) {
            for await (const text of response.textStream) {
              completedText += text;
              yield { type: "message.delta", text };
            }
            const responseText = await response.text;
            if (!completedText && responseText) {
              completedText = responseText;
            }
            break;
          }

          const calls: Array<{ toolCallId: string; toolName: string; input: unknown }> = [];
          let responseText = "";
          for await (const event of response.eventStream) {
            if (event.type === "text.delta") {
              responseText += event.text;
              completedText += event.text;
              yield { type: "message.delta", text: event.text };
            } else {
              calls.push(event);
            }
          }

          options?.signal?.throwIfAborted();
          if (calls.length === 0) {
            const resolvedText = await response.text;
            if (!responseText && resolvedText) {
              completedText += resolvedText;
            }
            break;
          }

          const responseMessages = response.responseMessages
            ? await response.responseMessages
            : [assistantToolCallMessage(calls, responseText)];
          messages = [...messages, ...responseMessages];
          const resultMessages: ModelMessage[] = [];

          for (const call of calls) {
            const tool = toolsByName.get(call.toolName);
            let result: AgentToolExecutionResult;

            if (!tool) {
              result = {
                status: "unavailable",
                reason: "模型请求了未授权的工具，本次未执行。",
                suggestion: "请使用 /help 查看可用命令。",
              };
              yield {
                type: "tool.status",
                toolCallId: call.toolCallId,
                status: "failed",
                message: result.reason,
              };
            } else if (executedToolCalls >= maxToolCalls) {
              disableTools = true;
              result = {
                status: "failed",
                message: `本轮最多执行 ${maxToolCalls} 次工具调用，后续调用已停止。`,
              };
              yield {
                type: "tool.status",
                toolCallId: call.toolCallId,
                status: "failed",
                message: result.message,
              };
            } else {
              executedToolCalls += 1;
              const execution = resolveToolExecution(tool, call.toolCallId, call.input, options);
              while (true) {
                const next = await execution.next();
                if (next.done) {
                  result = next.value;
                  break;
                }
                yield next.value;
              }
            }

            resultMessages.push(toolResultMessage(call.toolName, call.toolCallId, result));
          }

          messages = [...messages, ...resultMessages];
        }

        options?.signal?.throwIfAborted();
        yield {
          type: "message.completed",
          text: completedText,
        };
      } catch (error) {
        const normalizedError = toError(error);
        const toolCallingUnavailable =
          request.availableTools.length > 0 &&
          /(?:tool|function).*(?:not supported|unsupported|不可用|不支持)|(?:not supported|unsupported).*(?:tool|function)/iu.test(
            normalizedError.message,
          );
        yield {
          type: "error",
          error: toolCallingUnavailable
            ? new Error(`${normalizedError.message}\n${slashFallback(request.availableTools)}`, {
                cause: normalizedError,
              })
            : normalizedError,
        };
      } finally {
        isRunning = false;
      }
    },
  };
}
