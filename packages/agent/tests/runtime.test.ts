import type { Model, ModelMessage, ModelRequest, ModelResponse } from "@daijob/model";
import { expect, test } from "vite-plus/test";
import {
  createAgent,
  type Agent,
  type AgentEvent,
  type AgentRunOptions,
  type AgentRunRequest,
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
): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  const request: AgentRunRequest = {
    input,
    history,
    profileMarkdown: undefined,
    jobContext: undefined,
    availableTools: [],
  };

  for await (const event of agent.run(request, options)) {
    events.push(event);
  }

  return events;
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
