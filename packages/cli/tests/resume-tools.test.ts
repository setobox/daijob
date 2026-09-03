import { createAgent } from "@daijob/agent";
import type { Model } from "@daijob/model";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { JobAnalysis } from "../src/jobs/index.js";
import { createJobService } from "../src/jobs/index.js";
import { createProfileService, type ProfileDraft } from "../src/profiles/index.js";
import {
  createResumeService,
  type ResumeEditInput,
  type ResumeGenerationInput,
  type ResumeGenerator,
} from "../src/resumes/index.js";
import { createSessionConversation, createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";
import {
  CommandService,
  createAgentTools,
  createBuiltinToolRegistry,
  ToolExecutor,
} from "../src/tools/index.js";

const timestamp = "2026-09-03T00:00:00.000Z";
const profileDraft: ProfileDraft = {
  name: "张三",
  targetRole: "前端工程师",
  markdown: `# 张三

## 基本信息
张三
## 求职目标
前端工程师
## 核心优势
TypeScript
## 工作经历
无
## 项目经历
CLI 项目
## 技能
TypeScript
## 教育经历
本科
## 求职偏好
上海
## 补充信息
无`,
};
const jobAnalysis: JobAnalysis = {
  company: "示例科技",
  role: "前端工程师",
  techStack: ["TypeScript"],
  responsibilities: ["开发 CLI"],
  requirements: ["熟悉 TypeScript"],
};

test("generates and edits targeted resumes as idempotent versioned files", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-resume-tools-"));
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
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-1",
    });
    await jobs.create({
      profileId: "profile-1",
      jdMarkdown: "# JD\n需要 TypeScript",
      analysis: jobAnalysis,
    });
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => "session-1",
    });
    const owner = await sessions.create({
      kind: "job",
      title: "示例科技 / 前端工程师",
      profileId: "profile-1",
      jobId: "job-1",
    });
    const resumes = createResumeService(store);
    const generateInputs: ResumeGenerationInput[] = [];
    const editInputs: ResumeEditInput[] = [];
    const generator: ResumeGenerator = {
      async generate(input) {
        generateInputs.push(input);
        return "# 张三\n\n## 技能\nTypeScript";
      },
      async edit(input) {
        editInputs.push(input);
        return "# 张三\n\n## 项目经历\nCLI 项目\n\n## 技能\nTypeScript";
      },
    };
    let contentIndex = 0;
    const registry = createBuiltinToolRegistry(undefined, undefined, {
      profiles,
      jobs,
      resumes,
      generator,
      now: () => new Date(timestamp),
      createId: () => `resume-content-${++contentIndex}`,
    });
    const executor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });

    const generated = await executor.execute({
      toolId: "resume.generate",
      toolCallId: "generate-call",
      entryPoint: "slash",
      sessionId: owner.id,
      input: { mode: "auto" },
    });
    expect(generated).toMatchObject({
      status: "completed",
      presentation: {
        kind: "resume-created",
        markdownPath: expect.stringMatching(/示例科技-前端工程师-简历\(1\)\.md$/u),
      },
    });
    expect(generateInputs[0]).toMatchObject({
      profileMarkdown: expect.stringContaining("CLI 项目"),
      jobContext: expect.stringContaining("需要 TypeScript"),
    });

    expect(
      await executor.execute({
        toolId: "resume.generate",
        toolCallId: "generate-call",
        entryPoint: "agent",
        sessionId: owner.id,
        input: { mode: "auto" },
      }),
    ).toMatchObject({ status: "completed", reused: true });
    expect(generateInputs).toHaveLength(1);
    expect(await resumes.list()).toHaveLength(1);

    const edited = await executor.execute({
      toolId: "resume.edit",
      toolCallId: "edit-call",
      entryPoint: "slash",
      sessionId: owner.id,
      input: {
        resumeFile: "示例科技-前端工程师-简历(1).md",
        instructions: "把项目经历放到技能前面",
      },
    });
    expect(edited).toMatchObject({
      status: "completed",
      presentation: {
        kind: "resume-created",
        markdownPath: expect.stringMatching(/示例科技-前端工程师-简历\(2\)\.md$/u),
      },
    });
    expect(editInputs[0]).toMatchObject({
      instructions: "把项目经历放到技能前面",
      resumeMarkdown: expect.stringContaining("## 技能"),
      jobContext: expect.stringContaining("示例科技"),
    });
    expect((await resumes.read("示例科技-前端工程师-简历(1).md")).markdown).not.toContain(
      "## 项目经历",
    );
    expect((await sessions.get(owner.id)).contents).toMatchObject([
      { kind: "resume", markdown: expect.stringContaining("## 技能") },
      { kind: "resume", markdown: expect.stringContaining("## 项目经历") },
    ]);

    let responseIndex = 0;
    const model: Model = {
      supportsToolCalling: true,
      stream() {
        responseIndex += 1;
        if (responseIndex === 1) {
          return {
            textStream: (async function* empty() {})(),
            eventStream: (async function* callResumeTool() {
              yield {
                type: "tool.call" as const,
                toolCallId: "natural-resume-call",
                toolName: "resume__generate",
                input: { mode: "auto" },
              };
            })(),
            text: Promise.resolve(""),
          };
        }
        return {
          textStream: (async function* empty() {})(),
          eventStream: (async function* answer() {
            yield { type: "text.delta" as const, text: "已生成修改后的 Markdown 简历。" };
          })(),
          text: Promise.resolve("已生成修改后的 Markdown 简历。"),
        };
      },
    };
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      profiles,
      jobs,
      sessionId: owner.id,
      availableTools: () => createAgentTools(registry, executor, owner.id),
    });
    const events = [];
    for await (const event of conversation.run("生成修改后的简历 md")) {
      events.push(event);
    }

    expect(events.at(-1)).toEqual({
      type: "message.completed",
      text: "已生成修改后的 Markdown 简历。",
    });
    expect(generateInputs).toHaveLength(2);
    expect(await resumes.list()).toHaveLength(3);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("asks the user to choose a Job or general Profile before generating from home", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-resume-select-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, { manifest, createId: () => "profile-1" });
    await profiles.create(profileDraft);
    const jobs = createJobService(store, { createId: () => "job-1" });
    await jobs.create({
      profileId: "profile-1",
      jdMarkdown: "JD",
      analysis: jobAnalysis,
    });
    const resumes = createResumeService(store);
    const sessions = createSessionService(store, { createId: () => "session-1" });
    const owner = await sessions.create({ kind: "agent", title: "Agent" });
    const registry = createBuiltinToolRegistry(undefined, undefined, {
      profiles,
      jobs,
      resumes,
      generator: {
        async generate() {
          return "# 定向简历";
        },
        async edit() {
          throw new Error("unused");
        },
      },
    });
    const executor = new ToolExecutor(registry, sessions);
    const pending = await new CommandService(executor, {
      createId: () => "select-context",
    }).executeSlash({
      command: "/resume generate",
      sessionId: owner.id,
    });
    if (pending.status !== "interaction-required" || pending.interaction.kind !== "select") {
      throw new Error("Expected resume context selection.");
    }
    expect(pending.interaction.options.map((option) => option.label)).toEqual([
      "定向：示例科技 / 前端工程师",
      "通用：张三 / 前端工程师",
    ]);
    expect(
      await executor.resolveInteraction({
        sessionId: owner.id,
        interactionId: pending.interaction.id,
        value: "job.job-1",
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "resume-created" } });

    const generalPending = await executor.execute({
      toolId: "resume.generate",
      toolCallId: "select-general-context",
      entryPoint: "slash",
      sessionId: owner.id,
      input: { mode: "auto" },
    });
    if (
      generalPending.status !== "interaction-required" ||
      generalPending.interaction.kind !== "select"
    ) {
      throw new Error("Expected general resume context selection.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: owner.id,
        interactionId: generalPending.interaction.id,
        value: "profile.profile-1",
      }),
    ).toMatchObject({
      status: "completed",
      presentation: {
        markdownPath: expect.stringMatching(/张三-前端工程师-简历\(1\)\.md$/u),
      },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
