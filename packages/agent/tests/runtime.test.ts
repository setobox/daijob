import type { Model, ModelMessage, ModelRequest, ModelResponse } from "@daijob/model";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import {
  createAgent,
  type Agent,
  type AgentEvent,
  type AgentRunOptions,
  type AgentRunRequest,
  type AgentTool,
} from "../src/index.js";

interface FakeResponse {
  chunks: string[];
  text: string;
  error?: Error;
}

function createFakeModel(responses: FakeResponse[]) {
  const requests: ModelRequest[] = [];
  let responseIndex = 0;

  const model: Model = {
    stream(request): ModelResponse {
      requests.push(request);

      const response = responses[responseIndex];
      responseIndex += 1;

      if (!response) {
        throw new Error("Missing fake response.");
      }

      return {
        textStream: (async function* generateChunks() {
          for (const chunk of response.chunks) {
            yield chunk;
          }

          if (response.error) {
            throw response.error;
          }
        })(),
        text: Promise.resolve(response.text),
      };
    },
  };

  return { model, requests };
}

async function collectEvents(
  agent: Agent,
  input: string,
  options?: AgentRunOptions,
  history: ModelMessage[] = [],
  availableTools: readonly AgentTool[] = [],
): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  const request: AgentRunRequest = {
    input,
    history,
    profileMarkdown: undefined,
    jobContext: undefined,
    availableTools,
  };

  for await (const event of agent.run(request, options)) {
    events.push(event);
  }

  return events;
}

function createToolAwareModel(
  responses: Array<{
    events: Array<
      | { type: "text.delta"; text: string }
      | { type: "tool.call"; toolCallId: string; toolName: string; input: unknown }
    >;
    text: string;
  }>,
) {
  const requests: ModelRequest[] = [];
  let responseIndex = 0;
  const model: Model = {
    supportsToolCalling: true,
    stream(request) {
      requests.push(request);
      const response = responses[responseIndex++];
      if (!response) {
        throw new Error("Missing tool-aware response.");
      }
      return {
        textStream: (async function* emptyTextStream() {})(),
        eventStream: (async function* eventStream() {
          yield* response.events;
        })(),
        text: Promise.resolve(response.text),
      };
    },
  };
  return { model, requests };
}

function fakeTool(execute: AgentTool["execute"], overrides: Partial<AgentTool> = {}): AgentTool {
  return {
    id: "job.create",
    modelName: "job__create",
    title: "新增 Job",
    description: "根据 JD 创建 Job 会话。",
    inputSchema: z.object({ jd: z.string() }),
    slashCommand: "/job",
    execute,
    ...overrides,
  };
}

test("streams text and uses the explicit history supplied for the next turn", async () => {
  const { model, requests } = createFakeModel([
    { chunks: ["hel", "lo"], text: "hello" },
    { chunks: ["world"], text: "world" },
  ]);
  const agent = createAgent({ model, systemPrompt: "You help with job searches." });

  const firstEvents = await collectEvents(agent, "first");
  await collectEvents(agent, "second", undefined, [
    { role: "user", content: "first" },
    { role: "assistant", content: "hello" },
  ]);

  expect(firstEvents).toEqual([
    { type: "message.delta", text: "hel" },
    { type: "message.delta", text: "lo" },
    { type: "message.completed", text: "hello" },
  ]);
  expect(requests[1]).toMatchObject({
    system: "You help with job searches.",
    messages: [
      { role: "user", content: "first" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "second" },
    ],
  });
});

test("does not retain successful history inside the agent instance", async () => {
  const { model, requests } = createFakeModel([
    { chunks: ["first answer"], text: "first answer" },
    { chunks: ["second answer"], text: "second answer" },
  ]);
  const agent = createAgent({ model });

  await collectEvents(agent, "first");
  await collectEvents(agent, "second");

  expect(requests[1]?.messages).toEqual([{ role: "user", content: "second" }]);
});

test("does not commit a failed turn to history", async () => {
  const failure = new Error("provider failed");
  const { model, requests } = createFakeModel([
    { chunks: ["partial"], text: "partial", error: failure },
    { chunks: ["recovered"], text: "recovered" },
  ]);
  const agent = createAgent({ model });

  const failedEvents = await collectEvents(agent, "failed turn");
  await collectEvents(agent, "retry");

  expect(failedEvents).toEqual([
    { type: "message.delta", text: "partial" },
    { type: "error", error: failure },
  ]);
  expect(requests[1]?.messages).toEqual([{ role: "user", content: "retry" }]);
});

test("rejects an empty message without calling the model", async () => {
  const { model, requests } = createFakeModel([]);
  const agent = createAgent({ model });

  const events = await collectEvents(agent, "   ");

  expect(events).toEqual([
    {
      type: "error",
      error: expect.objectContaining({ message: "消息不能为空。" }),
    },
  ]);
  expect(requests).toEqual([]);
});

test("rejects a concurrent turn while the current turn is streaming", async () => {
  let continueStreaming: (() => void) | undefined;
  let markStreamStarted: (() => void) | undefined;
  const streamStarted = new Promise<void>((resolve) => {
    markStreamStarted = resolve;
  });
  const streamingCanContinue = new Promise<void>((resolve) => {
    continueStreaming = resolve;
  });

  const model: Model = {
    stream(): ModelResponse {
      return {
        textStream: (async function* generateChunks() {
          markStreamStarted?.();
          await streamingCanContinue;
          yield "done";
        })(),
        text: Promise.resolve("done"),
      };
    },
  };
  const agent = createAgent({ model });

  const firstTurn = collectEvents(agent, "first");
  await streamStarted;
  const concurrentEvents = await collectEvents(agent, "second");
  continueStreaming?.();
  const firstEvents = await firstTurn;

  expect(concurrentEvents).toEqual([
    {
      type: "error",
      error: expect.objectContaining({ message: "智能体正在处理上一条消息，请稍后再试。" }),
    },
  ]);
  expect(firstEvents).toEqual([
    { type: "message.delta", text: "done" },
    { type: "message.completed", text: "done" },
  ]);
});

test("can run another turn after the active turn is aborted", async () => {
  let markStreamStarted: (() => void) | undefined;
  const streamStarted = new Promise<void>((resolve) => {
    markStreamStarted = resolve;
  });
  let requestIndex = 0;

  const model: Model = {
    stream(request): ModelResponse {
      requestIndex += 1;

      if (requestIndex === 1) {
        return {
          textStream: (async function* generateChunks() {
            yield "partial";
            markStreamStarted?.();

            await new Promise<void>((_resolve, reject) => {
              request.signal?.addEventListener("abort", () => reject(request.signal?.reason), {
                once: true,
              });
            });
          })(),
          text: Promise.resolve("partial"),
        };
      }

      return {
        textStream: (async function* generateChunks() {
          yield "recovered";
        })(),
        text: Promise.resolve("recovered"),
      };
    },
  };
  const agent = createAgent({ model });
  const controller = new AbortController();

  const cancelledTurn = collectEvents(agent, "cancel me", { signal: controller.signal });
  await streamStarted;
  controller.abort();
  const cancelledEvents = await cancelledTurn;
  const recoveredEvents = await collectEvents(agent, "retry");

  expect(cancelledEvents[0]).toEqual({ type: "message.delta", text: "partial" });
  expect(cancelledEvents[1]).toEqual({
    type: "error",
    error: expect.objectContaining({ name: "AbortError" }),
  });
  expect(recoveredEvents).toEqual([
    { type: "message.delta", text: "recovered" },
    { type: "message.completed", text: "recovered" },
  ]);
});

test("executes an allowed tool and returns its result to the model before continuing", async () => {
  const { model, requests } = createToolAwareModel([
    {
      events: [
        {
          type: "tool.call",
          toolCallId: "call-job-1",
          toolName: "job__create",
          input: { jd: "Example JD" },
        },
      ],
      text: "",
    },
    {
      events: [{ type: "text.delta", text: "已创建 Job，下面给出沟通建议。" }],
      text: "已创建 Job，下面给出沟通建议。",
    },
  ]);
  const executions: unknown[] = [];
  const tool = fakeTool(async (input) => {
    executions.push(input);
    return {
      status: "completed",
      output: { company: "示例公司" },
      presentation: { message: "已创建 示例公司 / 前端工程师" },
    };
  });

  const events = await collectEvents(
    createAgent({ model }),
    "这家 JD 怎么发起沟通",
    undefined,
    [],
    [tool],
  );

  expect(executions).toEqual([
    expect.objectContaining({ toolCallId: "call-job-1", input: { jd: "Example JD" } }),
  ]);
  expect(events).toEqual([
    expect.objectContaining({ type: "tool.status", status: "running" }),
    expect.objectContaining({ type: "tool.status", status: "completed" }),
    { type: "message.delta", text: "已创建 Job，下面给出沟通建议。" },
    { type: "message.completed", text: "已创建 Job，下面给出沟通建议。" },
  ]);
  expect(requests[0]?.tools?.map((candidate) => candidate.name)).toEqual(["job__create"]);
  expect(requests[1]?.messages.at(-1)).toMatchObject({
    role: "tool",
    content: [
      expect.objectContaining({
        type: "tool-result",
        toolCallId: "call-job-1",
        toolName: "job__create",
      }),
    ],
  });
});

test("pauses for interaction and resumes the same tool call after approval", async () => {
  const { model } = createToolAwareModel([
    {
      events: [
        {
          type: "tool.call",
          toolCallId: "call-confirm-1",
          toolName: "job__create",
          input: { jd: "JD" },
        },
      ],
      text: "",
    },
    { events: [{ type: "text.delta", text: "已继续。" }], text: "已继续。" },
  ]);
  const interaction = { id: "confirm-1", kind: "confirm" };
  const events = await collectEvents(
    createAgent({ model }),
    "创建 Job",
    {
      requestInteraction: async (request) => {
        expect(request).toEqual({ toolCallId: "call-confirm-1", interaction });
        return {
          status: "completed",
          output: { ok: true },
          presentation: { message: "已创建 Job" },
        };
      },
    },
    [],
    [fakeTool(async () => ({ status: "interaction-required", interaction }))],
  );

  expect(events.map((event) => event.type)).toEqual([
    "tool.status",
    "interaction.requested",
    "interaction.resolved",
    "tool.status",
    "message.delta",
    "message.completed",
  ]);
});

test.each(["rejected", "cancelled"] as const)(
  "returns a %s interaction outcome to the model without retrying the tool",
  async (outcome) => {
    const { model, requests } = createToolAwareModel([
      {
        events: [
          {
            type: "tool.call",
            toolCallId: `call-${outcome}`,
            toolName: "job__create",
            input: { jd: "JD" },
          },
        ],
        text: "",
      },
      { events: [{ type: "text.delta", text: "已停止该操作。" }], text: "已停止该操作。" },
    ]);
    let toolRequests = 0;
    const events = await collectEvents(
      createAgent({ model }),
      "创建 Job",
      {
        requestInteraction: async () => ({ status: outcome, message: "用户没有授权执行。" }),
      },
      [],
      [
        fakeTool(async () => {
          toolRequests += 1;
          return {
            status: "interaction-required",
            interaction: { id: `interaction-${outcome}` },
          };
        }),
      ],
    );

    expect(toolRequests).toBe(1);
    expect(events).toContainEqual(
      expect.objectContaining({
        type: "interaction.resolved",
        outcome,
      }),
    );
    expect(requests[1]?.messages.at(-1)).toMatchObject({
      role: "tool",
      content: [
        expect.objectContaining({
          output: expect.objectContaining({ type: "execution-denied" }),
        }),
      ],
    });
  },
);

test("never executes an unknown tool requested by the model", async () => {
  const { model } = createToolAwareModel([
    {
      events: [{ type: "tool.call", toolCallId: "unknown-1", toolName: "shell__run", input: {} }],
      text: "",
    },
    { events: [{ type: "text.delta", text: "该操作不可用。" }], text: "该操作不可用。" },
  ]);
  let executionCount = 0;
  const events = await collectEvents(
    createAgent({ model }),
    "执行命令",
    undefined,
    [],
    [
      fakeTool(async () => {
        executionCount += 1;
        return { status: "failed", message: "不应执行" };
      }),
    ],
  );

  expect(executionCount).toBe(0);
  expect(events).toContainEqual(expect.objectContaining({ type: "tool.status", status: "failed" }));
});

test("stops executing after eight tool calls and removes tools from the final model step", async () => {
  const calls = Array.from({ length: 9 }, (_, index) => ({
    type: "tool.call" as const,
    toolCallId: `limit-${index + 1}`,
    toolName: "job__create",
    input: { jd: `JD ${index + 1}` },
  }));
  const { model, requests } = createToolAwareModel([
    { events: calls, text: "" },
    { events: [{ type: "text.delta", text: "工具调用已停止。" }], text: "工具调用已停止。" },
  ]);
  let executionCount = 0;
  await collectEvents(
    createAgent({ model }),
    "批量创建",
    undefined,
    [],
    [
      fakeTool(async () => {
        executionCount += 1;
        return { status: "completed", output: {}, presentation: { message: "完成" } };
      }),
    ],
  );

  expect(executionCount).toBe(8);
  expect(requests[1]?.tools).toBeUndefined();
});

test("suggests slash commands without side effects when tool calling is unsupported", async () => {
  let modelCalls = 0;
  let toolCalls = 0;
  const model: Model = {
    supportsToolCalling: false,
    stream() {
      modelCalls += 1;
      throw new Error("must not be called");
    },
  };
  const events = await collectEvents(
    createAgent({ model }),
    "创建 Job",
    undefined,
    [],
    [
      fakeTool(async () => {
        toolCalls += 1;
        return { status: "completed", output: {}, presentation: { message: "完成" } };
      }),
    ],
  );

  expect(modelCalls).toBe(0);
  expect(toolCalls).toBe(0);
  expect(events.at(-1)).toEqual({
    type: "message.completed",
    text: "当前模型不支持自动执行操作，请改用 /job。",
  });
});

test("adds a slash-command recovery hint when a provider rejects tool calling", async () => {
  let toolCalls = 0;
  const model: Model = {
    supportsToolCalling: true,
    stream() {
      throw new Error("tools are not supported by this model");
    },
  };
  const events = await collectEvents(
    createAgent({ model }),
    "创建 Job",
    undefined,
    [],
    [
      fakeTool(async () => {
        toolCalls += 1;
        return { status: "completed", output: {}, presentation: { message: "完成" } };
      }),
    ],
  );

  expect(toolCalls).toBe(0);
  expect(events).toEqual([
    {
      type: "error",
      error: expect.objectContaining({ message: expect.stringContaining("请改用 /job") }),
    },
  ]);
});
