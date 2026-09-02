import type { Model, ModelMessage } from "@daijob/model";
import type { AgentEvent } from "./events.js";

export interface AgentRunRequest {
  input: string;
  history: ModelMessage[];
  profileMarkdown: string | undefined;
  jobContext: string | undefined;
  availableTools: readonly unknown[];
}

export interface AgentRunOptions {
  signal?: AbortSignal;
  requestInteraction?: (request: unknown) => Promise<unknown>;
}

export interface Agent {
  run(request: AgentRunRequest, options?: AgentRunOptions): AsyncIterable<AgentEvent>;
}

export interface CreateAgentOptions {
  model: Model;
  systemPrompt?: string;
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

export function createAgent({ model, systemPrompt }: CreateAgentOptions): Agent {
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

        const effectiveSystemPrompt = buildSystemPrompt(
          systemPrompt,
          request.profileMarkdown,
          request.jobContext,
        );
        const response = model.stream({
          messages: [...request.history, userMessage],
          ...(effectiveSystemPrompt ? { system: effectiveSystemPrompt } : {}),
          ...(options?.signal === undefined ? {} : { signal: options.signal }),
        });

        for await (const text of response.textStream) {
          yield {
            type: "message.delta",
            text,
          };
        }

        options?.signal?.throwIfAborted();
        const assistantText = await response.text;
        options?.signal?.throwIfAborted();
        yield {
          type: "message.completed",
          text: assistantText,
        };
      } catch (error) {
        yield {
          type: "error",
          error: toError(error),
        };
      } finally {
        isRunning = false;
      }
    },
  };
}
