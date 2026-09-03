import { createAgent } from "@daijob/agent";
import type { Model } from "@daijob/model";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createContentExportService } from "../src/exports/index.js";
import { createJobService } from "../src/jobs/index.js";
import { createProfileService, type ProfileDraft } from "../src/profiles/index.js";
import { createResumeService } from "../src/resumes/index.js";
import { createSessionConversation, createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";
import { CommandService, createBuiltinToolRegistry, ToolExecutor } from "../src/tools/index.js";

const timestamp = "2026-09-03T00:00:00.000Z";
const profileDraft: ProfileDraft = {
  name: "档案甲",
  targetRole: "TypeScript 工程师",
  markdown: `# 档案甲

## 基本信息
档案甲
## 求职目标
TypeScript 工程师
## 核心优势
TypeScript CLI
## 工作经历
无
## 项目经历
开发过 CLI
## 技能
TypeScript
## 教育经历
本科
## 求职偏好
上海
## 补充信息
无`,
};

test("completes the persisted Profile, Job, conversation, save, export, and resume MVP path", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-mvp-flow-"));
  const rootPath = join(temporaryPath, ".daijob");
  const store = new LocalDataStore(rootPath, { now: () => new Date(timestamp) });
  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(timestamp),
      createId: () => "profile-mvp",
    });
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-mvp",
    });
    const resumes = createResumeService(store);
    const exports = createContentExportService(store);
    let sessionId = 0;
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionId}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "初始会话" });
    const registry = createBuiltinToolRegistry(
      {
        profiles,
        extractor: {
          async extract(path) {
            return { format: "md", path, text: "脱敏简历正文" };
          },
        },
        organizer: {
          async organize() {
            return profileDraft;
          },
        },
        async readTemplate() {
          return profileDraft.markdown;
        },
      },
      {
        profiles,
        jobs,
        sourceReader: {
          async read(value) {
            return { kind: "text", text: value };
          },
        },
        analyzer: {
          async analyze() {
            return {
              company: "招聘单位",
              role: "TypeScript 工程师",
              techStack: ["TypeScript"],
              responsibilities: ["开发 CLI"],
              requirements: ["具备 CLI 项目经验"],
            };
          },
        },
        now: () => new Date(timestamp),
      },
      {
        profiles,
        jobs,
        resumes,
        generator: {
          async generate() {
            return "# 档案甲\n\n## 求职目标\nTypeScript 工程师\n\n## 项目经历\n开发过 CLI\n";
          },
          async edit(input) {
            return input.resumeMarkdown;
          },
        },
        now: () => new Date(timestamp),
      },
      { exports, jobs, now: () => new Date(timestamp) },
    );
    const executor = new ToolExecutor(registry, sessions, { now: () => new Date(timestamp) });
    const commands = new CommandService(executor);

    const profilePending = await executor.execute({
      toolId: "profile.add",
      toolCallId: "profile-call",
      entryPoint: "slash",
      sessionId: owner.id,
      input: { resumePath: "resume.md" },
    });
    if (profilePending.status !== "interaction-required") {
      throw new Error("Expected Profile confirmation.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: owner.id,
        interactionId: profilePending.interaction.id,
        value: profileDraft,
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "profile-created" } });

    const agentStarted = await commands.executeSlash({
      command: "/agent 求职 Agent",
      sessionId: owner.id,
    });
    if (
      agentStarted.status !== "completed" ||
      agentStarted.presentation.kind !== "session-opened"
    ) {
      throw new Error("Expected Agent session.");
    }
    const agentSessionId = agentStarted.presentation.session.id;
    expect(agentStarted.presentation.session.profileId).toBe("profile-mvp");

    expect(
      await executor.execute({
        toolId: "job.create",
        toolCallId: "job-call",
        entryPoint: "agent",
        sessionId: agentSessionId,
        input: { jd: "招聘单位招聘 TypeScript 工程师，负责 CLI 开发。" },
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "job-created" } });

    const greeting =
      "可直接发送：您好，我对贵司 TypeScript 工程师岗位很感兴趣。我开发过 CLI，与岗位职责相关，期待进一步沟通。";
    const model: Model = {
      stream() {
        return {
          textStream: (async function* text() {
            yield greeting;
          })(),
          text: Promise.resolve(greeting),
        };
      },
    };
    let confirmations = 0;
    const conversation = createSessionConversation({
      agent: createAgent({ model }),
      sessions,
      profiles,
      jobs,
      sessionId: agentSessionId,
      now: () => new Date(timestamp),
      promptSave: ({ contentId, signal }) =>
        executor.execute({
          toolId: "content.export",
          toolCallId: `save-${contentId}`,
          entryPoint: "tui",
          sessionId: agentSessionId,
          input: { mode: "latest", contentIds: [contentId] },
          ...(signal === undefined ? {} : { signal }),
        }),
    });
    for await (const _event of conversation.run("怎么发起沟通", {
      async requestInteraction({ interaction }) {
        confirmations += 1;
        const interactionId = (interaction as { id: string }).id;
        return executor.resolveInteraction({
          sessionId: agentSessionId,
          interactionId,
          value: true,
        });
      },
    })) {
      // Consume the complete streaming and save-confirmation sequence.
    }
    expect(confirmations).toBe(1);

    const exportPending = await commands.executeSlash({
      command: "/export",
      sessionId: agentSessionId,
    });
    if (
      exportPending.status !== "interaction-required" ||
      exportPending.interaction.kind !== "multi-select"
    ) {
      throw new Error("Expected export selection.");
    }
    expect(exportPending.interaction.options.map((option) => option.label)).toEqual([
      "JD · 招聘单位 / TypeScript 工程师 JD",
      "沟通话术",
    ]);
    expect(
      await executor.resolveInteraction({
        sessionId: agentSessionId,
        interactionId: exportPending.interaction.id,
        value: exportPending.interaction.options.map((option) => option.id),
      }),
    ).toMatchObject({ status: "completed", presentation: { contentCount: 2 } });

    expect(
      await executor.execute({
        toolId: "resume.generate",
        toolCallId: "resume-call",
        entryPoint: "agent",
        sessionId: agentSessionId,
        input: { mode: "targeted" },
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "resume-created" } });

    const restartedSessions = createSessionService(new LocalDataStore(rootPath));
    const restored = await restartedSessions.get(agentSessionId);
    expect(restored).toMatchObject({ profileId: "profile-mvp", jobId: "job-mvp" });
    expect(restored.contents.map((content) => content.kind)).toEqual(["jd", "greeting", "resume"]);
    expect(await readdir(join(rootPath, "exports"))).toHaveLength(2);
    expect(await readdir(join(rootPath, "resumes"))).toHaveLength(1);
  } finally {
    await rm(temporaryPath, { recursive: true, force: true });
  }
});
