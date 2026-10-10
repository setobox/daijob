import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { z } from "zod";
import { createSessionService, type SessionService } from "../src/sessions/index.js";
import { createProfileService, type ProfileDraft } from "../src/profiles/index.js";
import { LocalDataStore } from "../src/storage/index.js";
import {
  CommandService,
  createAgentTools,
  createBuiltinToolRegistry,
  ToolExecutor,
  ToolRegistry,
  type ToolDefinition,
} from "../src/tools/index.js";

const timestamp = "2026-09-02T00:00:00.000Z";

interface ToolFixture {
  ownerId: string;
  sessions: SessionService;
  store: LocalDataStore;
}

async function withToolFixture(run: (fixture: ToolFixture) => Promise<void>): Promise<void> {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-tools-"));
  const store = new LocalDataStore(join(temporaryPath, ".daijob"), {
    now: () => new Date(timestamp),
  });
  let sessionSequence = 0;

  try {
    await store.initialize();
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionSequence}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    await run({ ownerId: owner.id, sessions, store });
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
}

test("filters registered tools by entry point and preserves execution policies", () => {
  const registry = createBuiltinToolRegistry();

  expect(registry.list("shell").map((tool) => tool.id)).toEqual([
    "provider.manage",
    "help",
    "session.list",
    "agent.start",
    "session.delete",
  ]);
  expect(registry.list("slash").map((tool) => tool.id)).toEqual([
    "provider.manage",
    "help",
    "session.list",
    "agent.start",
    "session.delete",
  ]);
  expect(registry.list("agent").map((tool) => tool.id)).toEqual([
    "help",
    "session.list",
    "agent.start",
  ]);
  expect(registry.get("help")?.executionPolicy ?? "auto").toBe("auto");
  expect(registry.get("session.delete")?.executionPolicy).toBe("confirm");
  expect(registry.getForEntryPoint("session.delete", "agent")).toBeUndefined();
});

test("adapts only agent-exposed registry tools to model-safe names", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const registry = createBuiltinToolRegistry();
    const tools = createAgentTools(registry, new ToolExecutor(registry, sessions), ownerId);

    expect(tools.map((tool) => [tool.id, tool.modelName, tool.slashCommand])).toEqual([
      ["help", "help", "/help"],
      ["session.list", "session__list", "/list"],
      ["agent.start", "agent__start", "/agent"],
    ]);
    expect(tools.some((tool) => tool.id === "session.delete")).toBe(false);
  });
});

test("revalidates input, persists missing-input interaction, and resumes without duplication", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const schema = z.strictObject({ value: z.number().int().positive() });
    let executions = 0;
    const tool: ToolDefinition<z.infer<typeof schema>, { doubled: number }> = {
      id: "test.double",
      title: "Double",
      description: "Doubles a number.",
      inputSchema: schema,
      expose: { shell: true, slash: true, agent: true },
      checkAvailability: () => ({ available: true }),
      async execute(_context, input) {
        executions += 1;
        return { doubled: input.value * 2 };
      },
      present(result) {
        return { kind: "message", message: String(result.doubled) };
      },
    };
    const registry = new ToolRegistry().register(tool);
    const firstExecutor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
      createId: () => "interaction-1",
    });
    const request = {
      toolId: tool.id,
      toolCallId: "call-1",
      entryPoint: "shell" as const,
      sessionId: ownerId,
      input: { value: "not-a-number" },
    };

    const missingInput = await firstExecutor.execute(request);
    expect(missingInput).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "form", id: "interaction-1" },
      reused: false,
    });
    expect(executions).toBe(0);
    expect((await sessions.get(ownerId)).toolInvocations[0]).toMatchObject({
      status: "awaiting-interaction",
      input: { value: "not-a-number" },
    });

    const restartedExecutor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });
    expect(await restartedExecutor.execute(request)).toMatchObject({
      status: "interaction-required",
      reused: true,
    });
    expect(executions).toBe(0);

    const completed = await restartedExecutor.resolveInteraction({
      sessionId: ownerId,
      interactionId: "interaction-1",
      value: { value: 3 },
    });
    expect(completed).toMatchObject({
      status: "completed",
      output: { doubled: 6 },
      reused: false,
    });
    expect(executions).toBe(1);

    expect(await restartedExecutor.execute(request)).toMatchObject({
      status: "completed",
      output: { doubled: 6 },
      reused: true,
    });
    expect(executions).toBe(1);
  });
});

test("returns an unavailable reason without calling the tool", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    let executions = 0;
    const inputSchema = z.strictObject({});
    const registry = new ToolRegistry().register({
      id: "test.unavailable",
      title: "Unavailable",
      description: "Always unavailable.",
      inputSchema,
      expose: { shell: true, slash: true, agent: true },
      checkAvailability: () => ({
        available: false,
        reason: "尚未选择个人信息。",
        suggestion: "请先执行 /add。",
      }),
      async execute() {
        executions += 1;
        return {};
      },
      present: () => ({ kind: "message", message: "never" }),
    });
    const executor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });

    expect(
      await executor.execute({
        toolId: "test.unavailable",
        toolCallId: "call-unavailable",
        entryPoint: "slash",
        sessionId: ownerId,
        input: {},
      }),
    ).toMatchObject({
      status: "unavailable",
      reason: "尚未选择个人信息。",
      suggestion: "请先执行 /add。",
    });
    expect(executions).toBe(0);
  });
});

test("does not expose deletion to agents and never deletes on reject, cancel, or restart", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const target = await sessions.create({ kind: "agent", title: "Target" });
    const registry = createBuiltinToolRegistry();
    const executor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
      createId: (() => {
        let index = 0;
        return () => `interaction-${++index}`;
      })(),
    });
    const baseRequest = {
      toolId: "session.delete",
      entryPoint: "tui" as const,
      sessionId: ownerId,
      input: { sessionId: target.id },
    };

    expect(
      await executor.execute({
        ...baseRequest,
        toolCallId: "agent-denied",
        entryPoint: "agent",
      }),
    ).toMatchObject({ status: "unavailable" });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(true);

    const rejected = await executor.execute({ ...baseRequest, toolCallId: "delete-reject" });
    expect(rejected).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "confirm" },
    });
    if (rejected.status !== "interaction-required") {
      throw new Error("Expected deletion confirmation.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: ownerId,
        interactionId: rejected.interaction.id,
        value: false,
      }),
    ).toMatchObject({ status: "rejected", reused: false });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(true);

    const cancelled = await executor.execute({ ...baseRequest, toolCallId: "delete-cancel" });
    if (cancelled.status !== "interaction-required") {
      throw new Error("Expected deletion confirmation.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: ownerId,
        interactionId: cancelled.interaction.id,
        value: undefined,
      }),
    ).toMatchObject({ status: "cancelled", reused: false });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(true);

    const pending = await executor.execute({ ...baseRequest, toolCallId: "delete-restart" });
    if (pending.status !== "interaction-required") {
      throw new Error("Expected deletion confirmation.");
    }
    const restartedExecutor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });
    expect(
      await restartedExecutor.execute({ ...baseRequest, toolCallId: "delete-restart" }),
    ).toMatchObject({ status: "interaction-required", reused: true });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(true);

    expect(
      await restartedExecutor.resolveInteraction({
        sessionId: ownerId,
        interactionId: pending.interaction.id,
        value: true,
      }),
    ).toMatchObject({
      status: "completed",
      presentation: { kind: "session-deleted", sessionId: target.id },
    });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(false);
  });
});

test("supplements a missing Shell argument before requesting destructive confirmation", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const target = await sessions.create({ kind: "agent", title: "Target" });
    let interactionSequence = 0;
    const executor = new ToolExecutor(createBuiltinToolRegistry(), sessions, {
      now: () => new Date(timestamp),
      createId: () => `interaction-${++interactionSequence}`,
    });
    const missingArgument = await executor.execute({
      toolId: "session.delete",
      toolCallId: "delete-with-input",
      entryPoint: "shell",
      sessionId: ownerId,
      input: { sessionId: undefined },
    });
    expect(missingArgument).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "form" },
    });

    const confirmation = await executor.execute({
      toolId: "session.delete",
      toolCallId: "delete-with-input",
      entryPoint: "shell",
      sessionId: ownerId,
      input: { sessionId: target.id },
    });
    expect(confirmation).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "confirm" },
    });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(true);

    expect(
      await executor.execute({
        toolId: "session.delete",
        toolCallId: "delete-with-input",
        entryPoint: "shell",
        sessionId: ownerId,
        input: { sessionId: target.id },
        approved: true,
      }),
    ).toMatchObject({ status: "completed" });
    expect((await sessions.list()).some((session) => session.id === target.id)).toBe(false);
  });
});

test("reuses a completed agent.start call instead of creating another session", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const executor = new ToolExecutor(createBuiltinToolRegistry(), sessions, {
      now: () => new Date(timestamp),
    });
    const request = {
      toolId: "agent.start",
      toolCallId: "agent-start-1",
      entryPoint: "slash" as const,
      sessionId: ownerId,
      input: { title: "求职规划" },
      approved: true,
    };

    const first = await executor.execute(request);
    const second = await executor.execute(request);
    expect(first).toMatchObject({ status: "completed", reused: false });
    expect(second).toMatchObject({ status: "completed", reused: true });
    expect(await sessions.list()).toHaveLength(2);
  });
});

test("selects a Profile before starting Agent and includes current context in help", async () => {
  await withToolFixture(async ({ ownerId, sessions, store }) => {
    const profiles = createProfileService(store, {
      manifest: await store.readManifest(),
      now: () => new Date(timestamp),
      createId: () => "profile-agent",
    });
    const created = await profiles.create(confirmedProfileDraft);
    const selectableProfiles = {
      ...profiles,
      get currentProfileId() {
        return undefined;
      },
    };
    const registry = createBuiltinToolRegistry({
      profiles: selectableProfiles,
      extractor: {
        async extract() {
          throw new Error("unused");
        },
      },
      async readTemplate() {
        return "unused";
      },
    });
    const executor = new ToolExecutor(registry, sessions, { now: () => new Date(timestamp) });
    const pending = await executor.execute({
      toolId: "agent.start",
      toolCallId: "agent-with-profile",
      entryPoint: "slash",
      sessionId: ownerId,
      input: { title: "求职 Agent" },
    });
    expect(pending).toMatchObject({
      status: "interaction-required",
      interaction: {
        kind: "select",
        options: [{ id: created.profile.id, label: "档案甲 / TypeScript 工程师" }],
      },
    });
    if (pending.status !== "interaction-required") {
      throw new Error("Expected Profile selection.");
    }
    const completed = await executor.resolveInteraction({
      sessionId: ownerId,
      interactionId: pending.interaction.id,
      value: created.profile.id,
    });
    expect(completed).toMatchObject({
      status: "completed",
      presentation: {
        kind: "session-opened",
        session: {
          title: "求职 Agent",
          profileId: "profile-agent",
          turns: [{ role: "assistant", content: expect.stringContaining("你想") }],
        },
      },
    });
    const refreshPending = await executor.execute({
      toolId: "profile.refresh",
      toolCallId: "refresh-with-profile-selection",
      entryPoint: "slash",
      sessionId: ownerId,
      input: {},
    });
    expect(refreshPending).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "select", options: [{ id: "profile-agent" }] },
    });
    if (refreshPending.status !== "interaction-required") {
      throw new Error("Expected Profile refresh selection.");
    }
    expect(
      await executor.resolveInteraction({
        sessionId: ownerId,
        interactionId: refreshPending.interaction.id,
        value: "profile-agent",
      }),
    ).toMatchObject({ status: "completed", presentation: { kind: "profile-refreshed" } });
    if (completed.status !== "completed" || completed.presentation.kind !== "session-opened") {
      throw new Error("Expected Agent session.");
    }
    const help = await executor.execute({
      toolId: "help",
      toolCallId: "help-context",
      entryPoint: "slash",
      sessionId: completed.presentation.session.id,
      input: {},
    });
    expect(help).toMatchObject({
      status: "completed",
      presentation: {
        message: expect.stringMatching(/我的资料：[\s\S]*当前职位：未选择[\s\S]*Esc/),
      },
    });
  });
});

test("routes Shell and slash list commands through equivalent tool presentations", async () => {
  await withToolFixture(async ({ ownerId, sessions }) => {
    const executor = new ToolExecutor(createBuiltinToolRegistry(), sessions, {
      now: () => new Date(timestamp),
    });
    let callSequence = 0;
    const commands = new CommandService(executor, {
      createId: () => `command-${++callSequence}`,
    });

    const shellResult = await commands.execute({
      entryPoint: "shell",
      sessionId: ownerId,
      toolId: "session.list",
      input: {},
      approved: true,
    });
    const slashResult = await commands.executeSlash({ command: "/list", sessionId: ownerId });

    expect(shellResult.status).toBe("completed");
    expect(slashResult.status).toBe("completed");
    if (shellResult.status !== "completed" || slashResult.status !== "completed") {
      throw new Error("Expected completed list commands.");
    }
    expect(shellResult.presentation.kind).toBe("session-list");
    expect(slashResult.presentation.kind).toBe("session-list");
    expect(slashResult.presentation.message).toBe(shellResult.presentation.message);

    const agentResult = await commands.executeSlash({
      command: '/agent "求职规划 Agent"',
      sessionId: ownerId,
    });
    expect(agentResult).toMatchObject({
      status: "completed",
      presentation: {
        kind: "session-opened",
        session: { title: "求职规划 Agent" },
      },
    });
  });
});

const confirmedProfileDraft: ProfileDraft = {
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
无
## 技能
TypeScript
## 教育经历
无
## 求职偏好
无
## 补充信息
无
`,
};

test("persists and resumes profile.add confirmation without duplicate profiles or files", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-profile-tool-"));
  const store = new LocalDataStore(join(temporaryPath, ".daijob"), {
    now: () => new Date(timestamp),
  });
  try {
    const manifest = await store.initialize();
    let sessionSequence = 0;
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionSequence}`,
    });
    const owner = await sessions.create({ kind: "agent", title: "Owner" });
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(timestamp),
      createId: () => "profile-1",
    });
    let extractions = 0;
    let organizations = 0;
    const registry = createBuiltinToolRegistry({
      profiles,
      extractor: {
        async extract(path) {
          extractions += 1;
          return { format: "md", path, text: "原始简历" };
        },
      },
      organizer: {
        async organize() {
          organizations += 1;
          return confirmedProfileDraft;
        },
      },
      async readTemplate() {
        return confirmedProfileDraft.markdown;
      },
    });
    const request = {
      toolId: "profile.add",
      toolCallId: "profile-add-1",
      entryPoint: "slash" as const,
      sessionId: owner.id,
      input: { resumePath: "resume.md" },
    };
    const firstExecutor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });
    const rejected = await firstExecutor.execute({
      ...request,
      toolCallId: "profile-add-rejected",
    });
    if (rejected.status !== "interaction-required") {
      throw new Error("Expected rejected profile confirmation.");
    }
    expect(
      await firstExecutor.resolveInteraction({
        sessionId: owner.id,
        interactionId: rejected.interaction.id,
        value: false,
      }),
    ).toMatchObject({ status: "rejected" });
    expect(await profiles.list()).toEqual([]);
    extractions = 0;
    organizations = 0;

    const pending = await firstExecutor.execute(request);
    expect(pending).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "form", title: "确认个人信息" },
    });
    expect(await profiles.list()).toEqual([]);

    const restartedExecutor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });
    expect(await restartedExecutor.execute(request)).toMatchObject({
      status: "interaction-required",
      reused: true,
    });
    expect(extractions).toBe(1);
    expect(organizations).toBe(1);
    if (pending.status !== "interaction-required") {
      throw new Error("Expected profile confirmation.");
    }

    const completed = await restartedExecutor.resolveInteraction({
      sessionId: owner.id,
      interactionId: pending.interaction.id,
      value: {
        name: "档案甲",
        targetRole: "高级 TypeScript 工程师",
        markdown: confirmedProfileDraft.markdown,
      },
    });
    expect(completed).toMatchObject({
      status: "completed",
      presentation: {
        kind: "profile-created",
        profile: { name: "档案甲", targetRole: "高级 TypeScript 工程师" },
        session: { kind: "profile", profileId: "profile-1" },
      },
    });
    expect(await profiles.list()).toHaveLength(1);
    expect(await sessions.list()).toHaveLength(2);

    expect(await restartedExecutor.execute(request)).toMatchObject({
      status: "completed",
      reused: true,
    });
    expect(await profiles.list()).toHaveLength(1);
    expect(await sessions.list()).toHaveLength(2);
  } finally {
    await rm(temporaryPath, { recursive: true, force: true });
  }
});

test("refreshes the manually edited Markdown selected by a profile session", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-profile-refresh-"));
  const store = new LocalDataStore(join(temporaryPath, ".daijob"), {
    now: () => new Date(timestamp),
  });
  try {
    const manifest = await store.initialize();
    let sessionSequence = 0;
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => `session-${++sessionSequence}`,
    });
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(timestamp),
      createId: () => "profile-1",
    });
    const created = await profiles.create(confirmedProfileDraft);
    const profileSession = await sessions.create({
      kind: "profile",
      title: "档案甲 / TypeScript 工程师",
      profileId: created.profile.id,
    });
    const editedMarkdown = `${confirmedProfileDraft.markdown}\n手工补充：开源项目`;
    await writeFile(created.absolutePath, editedMarkdown, "utf8");
    const registry = createBuiltinToolRegistry({
      profiles,
      extractor: {
        async extract() {
          throw new Error("unused");
        },
      },
      async readTemplate() {
        return "unused";
      },
    });
    const executor = new ToolExecutor(registry, sessions, {
      now: () => new Date(timestamp),
    });

    const result = await executor.execute({
      toolId: "profile.refresh",
      toolCallId: "refresh-1",
      entryPoint: "slash",
      sessionId: profileSession.id,
      input: {},
    });
    expect(result).toMatchObject({
      status: "completed",
      presentation: { kind: "profile-refreshed", markdown: editedMarkdown },
    });
  } finally {
    await rm(temporaryPath, { recursive: true, force: true });
  }
});
