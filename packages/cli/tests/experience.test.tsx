import { render } from "ink-testing-library";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { createApplicationRuntime, type ApplicationRuntime } from "../src/bootstrap.js";
import { App } from "../src/tui/app.js";
import { taskEntries } from "../src/tui/task-entry.js";
import { jobTaskTitle } from "../src/sessions/task-title.js";
import { sessionToModelHistory } from "../src/sessions/session-conversation.js";
import { createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";

type View = ReturnType<typeof render>;
async function input(view: View, value: string) {
  view.stdin.write(value);
  await new Promise<void>((resolve) => setTimeout(resolve, 30));
}
async function screen(view: View, value: string) {
  await vi.waitFor(() => expect(view.lastFrame()).toContain(value));
}
async function fixture(
  run: (runtime: ApplicationRuntime, root: string, calls: string[]) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), "daijob-experience-"));
  const calls: string[] = [];
  try {
    const runtime = await createApplicationRuntime(
      { modelId: "test", baseURL: "http://localhost/v1" },
      {
        dataRootPath: root,
        modelFactory: () => ({
          stream(request) {
            calls.push(JSON.stringify(request));
            return {
              text: Promise.resolve("收到你的需求"),
              textStream: (async function* () {
                yield "收到你的需求";
              })(),
            };
          },
        }),
      },
    );
    await run(runtime, root, calls);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("home submission creates a new task, never reuses the selected old JD, and restores its history after restart", async () => {
  await fixture(async (runtime, root, calls) => {
    expect(runtime.initialSessions).toEqual([]);
    const help = await runtime.executeSlashCommand({ command: "/help", sessionId: "" });
    expect(help).toMatchObject({ presentation: { message: expect.stringContaining("常用操作") } });
    const fullHelp = await runtime.executeSlashCommand({ command: "/help all", sessionId: "" });
    expect(fullHelp).toMatchObject({
      presentation: { message: expect.stringContaining("/refresh") },
    });
    await runtime.executeSlashCommand({ command: "/provider", sessionId: "" });
    const sessions = createSessionService(new LocalDataStore(root));
    expect(await sessions.list()).toEqual([]);
    const old = await runtime.createConversation!("旧公司");
    await sessions.save({ ...old, jobId: "old-job-never-used" });
    const view = render(
      <App
        {...runtime}
        initialSessions={[{ ...old, jobId: "old-job-never-used" }]}
        initialSessionId={old.id}
        viewport={{ columns: 80, rows: 24 }}
      />,
    );
    try {
      await input(view, "我想讨论下一步");
      await input(view, "\r");
      await screen(view, "收到你的需求");
      const saved = await sessions.list();
      const fresh = saved.find((session) => session.id !== old.id)!;
      expect(fresh.title).toBe("我想讨论下一步");
      expect(fresh.jobId).toBeUndefined();
      expect(calls).toHaveLength(1);
      expect(calls[0]).not.toContain("old-job-never-used");
      const restarted = await createApplicationRuntime(undefined, { dataRootPath: root });
      expect(
        restarted.initialSessions.find((session) => session.id === fresh.id)?.turns,
      ).toContainEqual(expect.objectContaining({ role: "assistant", content: "收到你的需求" }));
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});

test("task shortcuts introduce the task locally, preserve the task in model history and retain page drafts", async () => {
  await fixture(async (runtime, root, calls) => {
    const view = render(<App {...runtime} viewport={{ columns: 80, rows: 24 }} />);
    try {
      await input(view, "首页未发送草稿");
      await input(view, "\t");
      await input(view, "\u001b[B");
      await input(view, "\u001b[B");
      await input(view, "\r");
      await screen(view, "请提供目标职位的 JD");
      expect(calls).toEqual([]);
      const session = (await createSessionService(new LocalDataStore(root)).list())[0]!;
      expect(session.title).toBe("准备面试");
      expect(sessionToModelHistory(session)).toEqual([
        { role: "assistant", content: taskEntries[2].introduction },
      ]);
      expect(jobTaskTitle(session, "示例公司", "前端工程师")).toBe("示例公司 · 前端工程师");
      expect(
        jobTaskTitle({ ...session, title: "自定义名称", turns: [] }, "示例公司", "前端工程师"),
      ).toBe("自定义名称");
      await input(view, "对话草稿🙂");
      await input(view, "\u001b");
      await screen(view, "首页未发送草稿");
      await input(view, "\t");
      await input(view, "\t");
      await input(view, "\r");
      await screen(view, "对话草稿🙂");
      expect(calls).toEqual([]);
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});

test.each([
  [80, 24],
  [36, 18],
  [24, 12],
])("home focus remains usable at %s x %s", async (columns, rows) => {
  await fixture(async (runtime) => {
    const view = render(<App {...runtime} viewport={{ columns, rows }} />);
    try {
      expect(view.lastFrame()).toContain("Ctrl+C 退出");
      await input(view, "\t");
      await screen(view, "分析职位");
      await input(view, "\u001b[B");
      await screen(view, "优化简历");
      expect(view.lastFrame()).toContain("Ctrl+C 退出");
    } finally {
      view.unmount();
      view.cleanup();
    }
  });
});
