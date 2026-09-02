import type { Model, ModelRequest, ModelResponse } from "@daijob/model";
import { createAgent, type AgentRunOptions } from "@daijob/agent";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import {
  createSessionConversation,
  createSessionService,
  type SessionConversation,
} from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";

interface FakeResponse {
  chunks: string[];
  text: string;
  error?: Error;
}

const timestamp = "2026-09-02T00:00:00.000Z";

function sequence<T>(values: T[]): () => T {
  let index = 0;
  return () => {
    const value = values[index];
    index += 1;

    if (value === undefined) {
      throw new Error("Sequence exhausted.");
    }

    return value;
  };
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
  conversation: SessionConversation,
  input: string,
  options?: AgentRunOptions,
) {
  const events = [];

  for await (const event of conversation.run(input, options)) {
    events.push(event);
  }

  return events;
}

async function withTemporaryStore(
  run: (store: LocalDataStore, rootPath: string) => Promise<void>,
): Promise<void> {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-conversation-"));
  const rootPath = join(temporaryPath, ".daijob");
  const store = new LocalDataStore(rootPath, { now: () => new Date(timestamp) });

  try {
    await store.initialize();
    await run(store, rootPath);
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
}

test("reloads a completed conversation and supplies its history after restart", async () => {
  await withTemporaryStore(async (store, rootPath) => {
    const firstSessions = createSessionService(store, {
      createId: () => "session-1",
      now: () => new Date(timestamp),
    });
    const session = await firstSessions.create({ kind: "agent", title: "Agent" });
    const firstModel = createFakeModel([{ chunks: ["hel", "lo"], text: "hello" }]);
    const firstConversation = createSessionConversation({
      agent: createAgent({ model: firstModel.model }),
      sessions: firstSessions,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-1", "user-1"]),
    });

    expect(await collectEvents(firstConversation, "first")).toEqual([
      { type: "message.delta", text: "hel" },
      { type: "message.delta", text: "lo" },
      { type: "message.completed", text: "hello" },
    ]);

    const restartedStore = new LocalDataStore(rootPath);
    await restartedStore.initialize();
    const restartedSessions = createSessionService(restartedStore);
    const secondModel = createFakeModel([{ chunks: ["world"], text: "world" }]);
    const restartedConversation = createSessionConversation({
      agent: createAgent({ model: secondModel.model }),
      sessions: restartedSessions,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-2", "user-2"]),
    });

    await collectEvents(restartedConversation, "second");

    expect(secondModel.requests[0]?.messages).toEqual([
      { role: "user", content: "first" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "second" },
    ]);
    expect((await restartedSessions.get(session.id)).turns).toMatchObject([
      { role: "user", content: "first", status: "completed" },
      { role: "assistant", content: "hello", status: "completed" },
      { role: "user", content: "second", status: "completed" },
      { role: "assistant", content: "world", status: "completed" },
    ]);
  });
});

test("records a failed response without adding that turn to later model history", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store, {
      createId: () => "session-1",
      now: () => new Date(timestamp),
    });
    const session = await sessions.create({ kind: "agent", title: "Agent" });
    const failure = new Error("provider failed");
    const { model, requests } = createFakeModel([
      { chunks: ["partial"], text: "partial", error: failure },
      { chunks: ["recovered"], text: "recovered" },
    ]);
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-1", "user-1", "assistant-2", "user-2"]),
    });

    expect(await collectEvents(conversation, "failed turn")).toEqual([
      { type: "message.delta", text: "partial" },
      { type: "error", error: failure },
    ]);
    await collectEvents(conversation, "retry");

    expect(requests[1]?.messages).toEqual([{ role: "user", content: "retry" }]);
    expect((await sessions.get(session.id)).turns).toMatchObject([
      { role: "user", content: "failed turn", status: "completed" },
      {
        role: "assistant",
        content: "partial",
        status: "failed",
        error: "provider failed",
      },
      { role: "user", content: "retry", status: "completed" },
      { role: "assistant", content: "recovered", status: "completed" },
    ]);
  });
});

test("keeps an interrupted turn visible but does not replay it", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store, {
      createId: () => "session-1",
      now: () => new Date(timestamp),
    });
    const session = await sessions.create({ kind: "agent", title: "Agent" });
    await sessions.save({
      ...session,
      turns: [
        {
          id: "user-interrupted",
          role: "user",
          content: "unfinished question",
          status: "completed",
          createdAt: timestamp,
        },
        {
          id: "assistant-interrupted",
          role: "assistant",
          content: "partial answer",
          status: "interrupted",
          createdAt: timestamp,
        },
      ],
    });
    const { model, requests } = createFakeModel([{ chunks: ["new"], text: "new" }]);
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-new", "user-new"]),
    });

    await collectEvents(conversation, "new question");

    expect(requests[0]?.messages).toEqual([{ role: "user", content: "new question" }]);
    expect((await sessions.get(session.id)).turns[1]).toMatchObject({
      content: "partial answer",
      status: "interrupted",
    });
  });
});

test("records an aborted response as cancelled", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store, {
      createId: () => "session-1",
      now: () => new Date(timestamp),
    });
    const session = await sessions.create({ kind: "agent", title: "Agent" });
    let markStreamStarted: (() => void) | undefined;
    const streamStarted = new Promise<void>((resolve) => {
      markStreamStarted = resolve;
    });
    const model: Model = {
      stream(request): ModelResponse {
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
      },
    };
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-1", "user-1"]),
    });
    const controller = new AbortController();

    const eventsPromise = collectEvents(conversation, "cancel me", {
      signal: controller.signal,
    });
    await streamStarted;
    controller.abort();
    const events = await eventsPromise;

    expect(events[0]).toEqual({ type: "message.delta", text: "partial" });
    expect(events[1]).toMatchObject({
      type: "error",
      error: { name: "AbortError" },
    });
    expect((await sessions.get(session.id)).turns).toMatchObject([
      { role: "user", content: "cancel me", status: "completed" },
      { role: "assistant", content: "partial", status: "cancelled" },
    ]);
  });
});
