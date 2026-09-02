import type { Model, ModelRequest, ModelResponse } from "@daijob/model";
import { createAgent, type AgentRunOptions } from "@daijob/agent";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import {
  createSessionConversation,
  createSessionService,
  type SessionConversation,
} from "../src/sessions/index.js";
import { createProfileService } from "../src/profiles/index.js";
import { createJobService } from "../src/jobs/index.js";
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

test("supplies the selected and refreshed profile Markdown to every Agent turn", async () => {
  await withTemporaryStore(async (store) => {
    const profiles = createProfileService(store, {
      manifest: await store.readManifest(),
      now: () => new Date(timestamp),
      createId: () => "profile-1",
    });
    const markdown = `# 档案甲

## 基本信息
档案甲
## 求职目标
TypeScript 工程师
## 核心优势
TypeScript
## 工作经历
无
## 项目经历
无
## 技能
TypeScript
## 教育经历
无
## 求职偏好
无
## 补充信息
无`;
    const profile = await profiles.create({
      name: "档案甲",
      targetRole: "TypeScript 工程师",
      markdown,
    });
    const sessions = createSessionService(store, {
      createId: () => "session-1",
      now: () => new Date(timestamp),
    });
    const session = await sessions.create({
      kind: "agent",
      title: "Profile Agent",
      profileId: profile.profile.id,
    });
    const { model, requests } = createFakeModel([
      { chunks: ["first"], text: "first" },
      { chunks: ["second"], text: "second" },
    ]);
    const conversation = createSessionConversation({
      agent: createAgent({ model, systemPrompt: "基础提示" }),
      sessions,
      profiles,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-1", "user-1", "assistant-2", "user-2"]),
    });

    await collectEvents(conversation, "介绍我");
    expect(requests[0]?.system).toContain("基础提示");
    expect(requests[0]?.system).toContain("TypeScript 工程师");
    expect(requests[0]?.system).toContain("不得编造经历");

    const editedMarkdown = `${markdown}\n手工补充：Node.js`;
    await writeFile(profile.absolutePath, editedMarkdown, "utf8");
    await profiles.refresh();
    await collectEvents(conversation, "再介绍一次");
    expect(requests[1]?.system).toContain("手工补充：Node.js");
  });
});

test("supplies persisted Job structure and original JD to continued conversation", async () => {
  await withTemporaryStore(async (store) => {
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-1",
    });
    const createdJob = await jobs.create({
      profileId: "profile-1",
      jdMarkdown: "招聘单位招聘 TypeScript 工程师，负责 CLI 开发。",
      analysis: {
        company: "招聘单位",
        role: "TypeScript 工程师",
        techStack: ["TypeScript"],
        responsibilities: ["CLI 开发"],
        requirements: ["熟悉 Node.js"],
      },
    });
    const sessions = createSessionService(store, {
      createId: () => "session-job",
      now: () => new Date(timestamp),
    });
    const session = await sessions.create({
      kind: "job",
      title: "招聘单位 / TypeScript 工程师",
      jobId: createdJob.job.id,
    });
    const { model, requests } = createFakeModel([{ chunks: ["answer"], text: "answer" }]);
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      jobs,
      sessionId: session.id,
      now: () => new Date(timestamp),
      createId: sequence(["assistant-job", "user-job"]),
    });

    await collectEvents(conversation, "这个岗位怎么样？");

    expect(requests[0]?.system).toContain("当前 Job");
    expect(requests[0]?.system).toContain("公司：招聘单位");
    expect(requests[0]?.system).toContain("职责：CLI 开发");
    expect(requests[0]?.system).toContain("原始 JD");
  });
});
