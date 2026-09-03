import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createAgent } from "@daijob/agent";
import type { Model } from "@daijob/model";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createJobService, createJobSourceReader, type JobAnalysis } from "../src/jobs/index.js";
import {
  createProfileService,
  type ProfileDraft,
  type ProfileService,
} from "../src/profiles/index.js";
import { createResumeDocumentExtractor } from "../src/profiles/index.js";
import { createSessionConversation, createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";
import {
  CommandService,
  createAgentTools,
  createBuiltinToolRegistry,
  ToolExecutor,
} from "../src/tools/index.js";

const timestamp = "2026-09-02T00:00:00.000Z";
const profileDraft: ProfileDraft = {
  name: "档案甲",
  targetRole: "TypeScript 工程师",
  markdown: `# 档案甲

## 基本信息
档案甲
## 求职目标
TypeScript 工程师
## 核心优势
TypeScript
## 工作经历
无
## 项目经历
CLI
## 技能
TypeScript
## 教育经历
本科
## 求职偏好
上海
## 补充信息
无`,
};
const analysis: JobAnalysis = {
  company: "招聘单位",
  role: "高级 TypeScript 工程师",
  techStack: ["TypeScript", "Node.js"],
  responsibilities: ["开发 CLI"],
  requirements: ["熟悉 TypeScript"],
};

function withoutCurrentProfile(profiles: ProfileService): ProfileService {
  return {
    get currentProfileId() {
      return undefined;
    },
    create: (draft) => profiles.create(draft),
    get: (profileId) => profiles.get(profileId),
    list: () => profiles.list(),
    readMarkdown: (profileId) => profiles.readMarkdown(profileId),
    remove: (profileId) => profiles.remove(profileId),
    refresh: (profileId) => profiles.refresh(profileId),
  };
}

test("creates one idempotent Job, JD content block, and default summary", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-tool-"));
  const store = new LocalDataStore(join(directory, ".daijob"), {
    now: () => new Date(timestamp),
  });
  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(timestamp),
      createId: () => "profile-1",
    });
    await profiles.create(profileDraft);
    let sessionIndex = 0;
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionIndex}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    let jobIndex = 0;
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => `job-${++jobIndex}`,
    });
    const readValues: string[] = [];
    const registry = createBuiltinToolRegistry(
      {
        profiles,
        extractor: {
          async extract() {
            throw new Error("unused");
          },
        },
        async readTemplate() {
          return "unused";
        },
      },
      {
        profiles,
        jobs,
        sourceReader: {
          async read(value) {
            readValues.push(value);
            return { kind: "text", text: value };
          },
        },
        analyzer: {
          async analyze() {
            return analysis;
          },
        },
        now: () => new Date(timestamp),
        createId: (() => {
          let index = 0;
          return () => `content-${++index}`;
        })(),
      },
    );
    const executor = new ToolExecutor(registry, sessions, { now: () => new Date(timestamp) });
    const request = {
      toolId: "job.create",
      toolCallId: "job-call-1",
      entryPoint: "slash" as const,
      sessionId: owner.id,
      input: { jd: "第一行\n第二行", sourceMode: "auto" },
    };

    const commands = new CommandService(executor, { createId: () => "job-call-1" });
    const first = await commands.executeSlash({
      command: "/job 第一行\n第二行",
      sessionId: owner.id,
    });
    expect(first).toMatchObject({
      status: "completed",
      presentation: {
        kind: "job-created",
        job: { id: "job-1", profileId: "profile-1", company: "招聘单位" },
        session: { kind: "job", profileId: "profile-1", jobId: "job-1" },
        summary: expect.stringContaining("技术栈要求：TypeScript、Node.js"),
      },
    });
    expect(readValues).toEqual(["第一行\n第二行"]);
    expect(await jobs.list()).toHaveLength(1);
    expect(await sessions.list()).toHaveLength(2);
    const jobSession = (await sessions.list()).find((session) => session.jobId === "job-1");
    expect(jobSession?.contents).toMatchObject([{ kind: "jd", markdown: "第一行\n第二行\n" }]);
    expect(jobSession?.turns).toMatchObject([
      { role: "user", content: "已导入 JD。" },
      { role: "assistant", content: expect.stringContaining("请问您需要") },
    ]);

    expect(await executor.execute(request)).toMatchObject({ status: "completed", reused: true });
    expect(await jobs.list()).toHaveLength(1);
    expect(await sessions.list()).toHaveLength(2);
    expect(readValues).toHaveLength(1);

    const missingJd = await executor.execute({
      toolId: "job.create",
      toolCallId: "job-missing-input",
      entryPoint: "shell",
      sessionId: owner.id,
      input: { jd: undefined },
    });
    if (missingJd.status !== "interaction-required") {
      throw new Error("Expected JD input form.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: owner.id,
        interactionId: missingJd.interaction.id,
        value: { jd: "补充后的 JD" },
      }),
    ).toMatchObject({
      status: "completed",
      presentation: { kind: "job-created", job: { id: "job-2" } },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("turns a natural-language JD request into job.create and continues the answer", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-agent-job-"));
  const store = new LocalDataStore(join(directory, ".daijob"), {
    now: () => new Date(timestamp),
  });
  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(timestamp),
      createId: () => "profile-1",
    });
    await profiles.create(profileDraft);
    let sessionIndex = 0;
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionIndex}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-1",
    });
    const registry = createBuiltinToolRegistry(undefined, {
      profiles,
      jobs,
      sourceReader: {
        async read(value) {
          return { kind: "text", text: value };
        },
      },
      analyzer: {
        async analyze() {
          return analysis;
        },
      },
      now: () => new Date(timestamp),
      createId: (() => {
        let index = 0;
        return () => `job-content-${++index}`;
      })(),
    });
    const executor = new ToolExecutor(registry, sessions, { now: () => new Date(timestamp) });
    const modelRequests: Parameters<Model["stream"]>[0][] = [];
    let responseIndex = 0;
    const model: Model = {
      supportsToolCalling: true,
      stream(request) {
        modelRequests.push(request);
        responseIndex += 1;
        if (responseIndex === 1) {
          return {
            textStream: (async function* empty() {})(),
            eventStream: (async function* callJob() {
              yield {
                type: "tool.call" as const,
                toolCallId: "natural-job-call",
                toolName: "job__create",
                input: { jd: "招聘单位招聘 TypeScript 工程师" },
              };
            })(),
            text: Promise.resolve(""),
          };
        }
        return {
          textStream: (async function* empty() {})(),
          eventStream: (async function* answer() {
            yield {
              type: "text.delta" as const,
              text: "可直接发送：您好，我关注到贵司招聘岗位。我做过 TypeScript CLI 项目，与岗位方向相关，期待进一步沟通。",
            };
          })(),
          text: Promise.resolve(
            "可直接发送：您好，我关注到贵司招聘岗位。我做过 TypeScript CLI 项目，与岗位方向相关，期待进一步沟通。",
          ),
        };
      },
    };
    let turnIndex = 0;
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      profiles,
      jobs,
      sessionId: owner.id,
      availableTools: () => createAgentTools(registry, executor, owner.id),
      now: () => new Date(timestamp),
      createId: () => `turn-${++turnIndex}`,
    });
    const events = [];

    for await (const event of conversation.run(
      "这家 JD 如下，怎么发起沟通：招聘单位招聘 TypeScript 工程师",
    )) {
      events.push(event);
    }

    expect(await jobs.list()).toHaveLength(1);
    expect(events).toContainEqual({
      type: "message.completed",
      text: "可直接发送：您好，我关注到贵司招聘岗位。我做过 TypeScript CLI 项目，与岗位方向相关，期待进一步沟通。",
    });
    expect(modelRequests).toHaveLength(2);
    expect(modelRequests[1]?.messages.at(-1)).toMatchObject({
      role: "tool",
      content: [expect.objectContaining({ toolCallId: "natural-job-call" })],
    });
    const savedOwner = await sessions.get(owner.id);
    expect(savedOwner).toMatchObject({ profileId: "profile-1", jobId: "job-1" });
    expect(savedOwner.toolInvocations).toMatchObject([
      { toolCallId: "natural-job-call", toolId: "job.create", status: "completed" },
    ]);
    expect(savedOwner.contents).toMatchObject([
      {
        kind: "jd",
        markdown: "招聘单位招聘 TypeScript 工程师\n",
      },
      {
        kind: "greeting",
        markdown:
          "可直接发送：您好，我关注到贵司招聘岗位。我做过 TypeScript CLI 项目，与岗位方向相关，期待进一步沟通。\n",
      },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("selects a Profile before creating a Job and restores that selection interaction", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-select-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    const manifest = await store.initialize();
    const actualProfiles = createProfileService(store, {
      manifest,
      createId: () => "profile-1",
    });
    await actualProfiles.create(profileDraft);
    const profiles = withoutCurrentProfile(actualProfiles);
    let sessionIndex = 0;
    const sessions = createSessionService(store, {
      createId: () => `session-${++sessionIndex}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    const jobs = createJobService(store, { createId: () => "job-1" });
    const registry = createBuiltinToolRegistry(undefined, {
      profiles,
      jobs,
      sourceReader: {
        async read(value) {
          return { kind: "text", text: value };
        },
      },
      analyzer: {
        async analyze() {
          return analysis;
        },
      },
    });
    const firstExecutor = new ToolExecutor(registry, sessions);
    const request = {
      toolId: "job.create",
      toolCallId: "job-select-call",
      entryPoint: "shell" as const,
      sessionId: owner.id,
      input: { jd: "JD", sourceMode: "text" },
    };
    const pending = await firstExecutor.execute(request);
    expect(pending).toMatchObject({
      status: "interaction-required",
      interaction: {
        kind: "select",
        title: "选择个人信息",
        options: [{ id: "profile-1", label: "档案甲 / TypeScript 工程师" }],
      },
    });

    const restartedExecutor = new ToolExecutor(registry, sessions);
    expect(await restartedExecutor.execute(request)).toMatchObject({
      status: "interaction-required",
      reused: true,
    });
    expect(
      await restartedExecutor.execute({
        ...request,
        input: { ...request.input, profileId: "profile-1" },
        approved: true,
      }),
    ).toMatchObject({
      status: "completed",
      presentation: { kind: "job-created", job: { profileId: "profile-1" } },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("creates equivalent Job data from direct text and a local JD file across Shell and slash", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-source-flow-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    const jdText = "招聘单位招聘 TypeScript 工程师\n负责 CLI 开发";
    await writeFile(join(directory, "jd.md"), jdText, "utf8");
    const profiles = createProfileService(store, {
      manifest: await store.initialize(),
      createId: () => "profile-1",
    });
    await profiles.create(profileDraft);
    let sessionIndex = 0;
    const sessions = createSessionService(store, {
      createId: () => `session-${++sessionIndex}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    let jobIndex = 0;
    const jobs = createJobService(store, { createId: () => `job-${++jobIndex}` });
    const executor = new ToolExecutor(
      createBuiltinToolRegistry(undefined, {
        profiles,
        jobs,
        sourceReader: createJobSourceReader(createResumeDocumentExtractor(directory), directory),
        analyzer: {
          async analyze() {
            return analysis;
          },
        },
      }),
      sessions,
    );

    const fromText = await executor.execute({
      toolId: "job.create",
      toolCallId: "job-text",
      entryPoint: "shell",
      sessionId: owner.id,
      input: { jd: jdText, sourceMode: "text" },
    });
    const fromFile = await executor.execute({
      toolId: "job.create",
      toolCallId: "job-file",
      entryPoint: "slash",
      sessionId: owner.id,
      input: { jd: "jd.md", sourceMode: "file" },
    });
    expect(fromText.status).toBe("completed");
    expect(fromFile.status).toBe("completed");
    if (fromText.status !== "completed" || fromFile.status !== "completed") {
      throw new Error("Expected both Job inputs to complete.");
    }
    const textJob = (fromText.output as { job: JobAnalysis & { id: string; jdPath: string } }).job;
    const fileJob = (fromFile.output as { job: JobAnalysis & { id: string; jdPath: string } }).job;
    expect({
      company: fileJob.company,
      role: fileJob.role,
      techStack: fileJob.techStack,
      responsibilities: fileJob.responsibilities,
      requirements: fileJob.requirements,
    }).toEqual({
      company: textJob.company,
      role: textJob.role,
      techStack: textJob.techStack,
      responsibilities: textJob.responsibilities,
      requirements: textJob.requirements,
    });
    expect(await jobs.readJd(textJob.id)).toBe(await jobs.readJd(fileJob.id));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("requests missing JD input and blocks Job creation when no Profile exists", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-input-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, { manifest });
    const sessions = createSessionService(store, { createId: () => "session-1" });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    const registry = createBuiltinToolRegistry(undefined, {
      profiles,
      jobs: createJobService(store),
      sourceReader: {
        async read(value) {
          return { kind: "text", text: value };
        },
      },
      analyzer: {
        async analyze() {
          return analysis;
        },
      },
    });
    const executor = new ToolExecutor(registry, sessions);

    const missingJd = await executor.execute({
      toolId: "job.create",
      toolCallId: "missing-jd",
      entryPoint: "slash",
      sessionId: owner.id,
      input: { jd: undefined },
    });
    expect(missingJd).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "form" },
    });
    if (missingJd.status !== "interaction-required") {
      throw new Error("Expected JD input form.");
    }
    await executor.resolveInteraction({
      sessionId: owner.id,
      interactionId: missingJd.interaction.id,
      value: undefined,
    });
    expect(
      await executor.execute({
        toolId: "job.create",
        toolCallId: "no-profile",
        entryPoint: "slash",
        sessionId: owner.id,
        input: { jd: "JD" },
      }),
    ).toMatchObject({
      status: "unavailable",
      reason: "尚未创建个人信息。",
      suggestion: expect.stringContaining("/add"),
    });
    expect(await createJobService(store).list()).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
