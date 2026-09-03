import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import type { SessionContentBlock } from "../src/domain/index.js";
import { createContentExportService } from "../src/exports/index.js";
import { createJobService } from "../src/jobs/index.js";
import { createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";
import {
  CommandService,
  createContentExportTool,
  ToolExecutor,
  ToolRegistry,
} from "../src/tools/index.js";

const timestamp = "2026-09-03T00:00:00.000Z";

async function withFixture(
  run: (fixture: {
    rootPath: string;
    sessionId: string;
    executor: ToolExecutor;
    commands: CommandService;
    sessions: ReturnType<typeof createSessionService>;
  }) => Promise<void>,
): Promise<void> {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-export-"));
  const rootPath = join(temporaryPath, ".daijob");
  const store = new LocalDataStore(rootPath, { now: () => new Date(timestamp) });
  try {
    await store.initialize();
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-export",
    });
    await jobs.create({
      profileId: "profile-export",
      jdMarkdown: "# 原始 JD\n需要 TypeScript",
      analysis: {
        company: "示例科技",
        role: "CLI 工程师",
        techStack: ["TypeScript"],
        responsibilities: [],
        requirements: [],
      },
    });
    const sessions = createSessionService(store, {
      now: () => new Date(timestamp),
      createId: () => "session-export",
    });
    const session = await sessions.create({
      kind: "job",
      title: "示例科技 / CLI 工程师",
      profileId: "profile-export",
      jobId: "job-export",
    });
    const contents: SessionContentBlock[] = [
      {
        id: "intro-1",
        kind: "introduction",
        title: "一分钟自我介绍",
        markdown: "介绍正文",
        createdAt: "2026-09-03T00:00:03.000Z",
      },
      {
        id: "jd-1",
        kind: "jd",
        title: "岗位 JD",
        markdown: "JD 正文",
        createdAt: "2026-09-03T00:00:02.000Z",
      },
      {
        id: "greeting-1",
        kind: "greeting",
        title: "沟通话术",
        markdown: "话术正文",
        createdAt: "2026-09-03T00:00:01.000Z",
      },
    ];
    await sessions.save({ ...session, contents });
    const registry = new ToolRegistry().register(
      createContentExportTool({
        exports: createContentExportService(store),
        jobs,
        now: () => new Date(timestamp),
      }),
    );
    const executor = new ToolExecutor(registry, sessions);
    await run({
      rootPath,
      sessionId: session.id,
      executor,
      commands: new CommandService(executor, { createId: () => "slash-export" }),
      sessions,
    });
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
}

test("actively exporting a session requests ordered multi-selection and writes one combined file", async () => {
  await withFixture(async ({ rootPath, sessionId, executor, commands }) => {
    const pending = await commands.executeSlash({ command: "/export", sessionId });
    expect(pending).toMatchObject({
      status: "interaction-required",
      interaction: {
        kind: "multi-select",
        options: [{ id: "jd-1" }, { id: "greeting-1" }, { id: "intro-1" }],
        minimumSelections: 1,
      },
    });
    if (pending.status !== "interaction-required") {
      throw new Error("Expected export selection.");
    }

    const completed = await executor.resolveInteraction({
      sessionId,
      interactionId: pending.interaction.id,
      value: ["intro-1", "jd-1", "greeting-1"],
    });
    expect(completed).toMatchObject({
      status: "completed",
      presentation: { kind: "content-exported", contentCount: 3 },
    });
    if (completed.status !== "completed") {
      throw new Error("Expected completed export.");
    }
    if (completed.presentation.kind !== "content-exported") {
      throw new Error("Expected content export presentation.");
    }
    const markdown = await readFile(completed.presentation.markdownPath, "utf8");
    expect(markdown.indexOf("## 岗位 JD")).toBeLessThan(markdown.indexOf("## 沟通话术"));
    expect(markdown.indexOf("## 沟通话术")).toBeLessThan(markdown.indexOf("## 一分钟自我介绍"));
    expect(completed.presentation.markdownPath).toContain(
      join(rootPath, "exports", "示例科技-CLI 工程师-会话资料(1).md"),
    );
  });
});

test("latest export confirms once and remains idempotent after restart", async () => {
  await withFixture(async ({ rootPath, sessionId, executor, sessions }) => {
    const request = {
      toolId: "content.export",
      toolCallId: "save-greeting-1",
      entryPoint: "tui" as const,
      sessionId,
      input: { mode: "latest", contentIds: ["greeting-1"] },
    };
    const pending = await executor.execute(request);
    expect(pending).toMatchObject({
      status: "interaction-required",
      interaction: { kind: "confirm", confirmLabel: "保存" },
    });
    if (pending.status !== "interaction-required") {
      throw new Error("Expected save confirmation.");
    }
    const restarted = new ToolExecutor(
      new ToolRegistry().register(
        createContentExportTool({
          exports: createContentExportService(new LocalDataStore(rootPath)),
          jobs: createJobService(new LocalDataStore(rootPath)),
        }),
      ),
      sessions,
    );
    expect(await restarted.execute(request)).toMatchObject({
      status: "interaction-required",
      reused: true,
    });
    const completed = await restarted.resolveInteraction({
      sessionId,
      interactionId: pending.interaction.id,
      value: true,
    });
    expect(completed).toMatchObject({
      status: "completed",
      presentation: {
        kind: "content-exported",
        markdownPath: expect.stringContaining("示例科技-CLI 工程师-沟通话术(1).md"),
      },
    });
    expect(await restarted.execute(request)).toMatchObject({ status: "completed", reused: true });
    expect(
      await restarted.execute({
        toolId: "content.export",
        toolCallId: "explicit-second-export",
        entryPoint: "slash",
        sessionId,
        input: { mode: "selection", contentIds: ["greeting-1"] },
      }),
    ).toMatchObject({
      status: "completed",
      presentation: { markdownPath: expect.stringContaining("沟通话术(2).md") },
    });
    expect(await readdir(join(rootPath, "exports"))).toHaveLength(2);
  });
});

test("rejecting, cancelling, or exporting an empty session never creates a file", async () => {
  await withFixture(async ({ rootPath, sessionId, executor, sessions }) => {
    for (const [toolCallId, value] of [
      ["save-rejected", false],
      ["save-cancelled", undefined],
    ] as const) {
      const pending = await executor.execute({
        toolId: "content.export",
        toolCallId,
        entryPoint: "tui",
        sessionId,
        input: { mode: "latest", contentIds: ["greeting-1"] },
      });
      if (pending.status !== "interaction-required") {
        throw new Error("Expected save confirmation.");
      }
      expect(
        await executor.resolveInteraction({
          sessionId,
          interactionId: pending.interaction.id,
          value,
        }),
      ).toMatchObject({ status: value === false ? "rejected" : "cancelled" });
    }
    expect(await readdir(join(rootPath, "exports"))).toEqual([]);

    const current = await sessions.get(sessionId);
    await sessions.save({ ...current, contents: [] });
    expect(
      await executor.execute({
        toolId: "content.export",
        toolCallId: "empty-export",
        entryPoint: "slash",
        sessionId,
        input: { mode: "selection" },
      }),
    ).toMatchObject({ status: "unavailable", reason: "当前会话没有可导出的完成内容。" });
    expect(await readdir(join(rootPath, "exports"))).toEqual([]);
  });
});
