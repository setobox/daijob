import { renderToString } from "ink";
import { render } from "ink-testing-library";
import { expect, test } from "vite-plus/test";
import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApplicationRuntime, type ApplicationRuntime } from "../src/bootstrap.js";
import { loadLlmConfig } from "../src/config.js";
import { DataStoreError, discoverDataRoots } from "../src/storage/index.js";
import type { DataRootSelection } from "../src/storage/index.js";
import { DataRootChoiceSummary, StartupApp } from "../src/tui/startup-app.js";

const keys = {
  down: "\u001B[B",
  right: "\u001B[C",
  enter: "\r",
  escape: "\u001B",
  ctrlC: "\u0003",
} as const;

const timestamp = "2026-09-03T00:00:00.000Z";
const selection: Extract<DataRootSelection, { kind: "none" }> = {
  kind: "none",
  candidates: [
    { scope: "global", path: "C:\\Users\\demo\\.daijob", exists: false },
    { scope: "local", path: "D:\\Project\\demo\\.daijob", exists: false },
  ],
};

function runtime(): ApplicationRuntime {
  const session = {
    id: "session-startup",
    kind: "agent" as const,
    title: "启动后的会话",
    createdAt: timestamp,
    updatedAt: timestamp,
    turns: [],
    contents: [],
    toolInvocations: [],
  };
  return {
    initialSessions: [session],
    initialSessionId: session.id,
    getConversation() {
      return {
        sessionId: session.id,
        async *run() {},
      };
    },
    async executeCommand() {
      return {
        status: "failed",
        toolCallId: "unused",
        message: "unused",
        reused: false,
      };
    },
    async executeSlashCommand() {
      return {
        status: "failed",
        toolCallId: "unused",
        message: "unused",
        reused: false,
      };
    },
    async resolveInteraction() {
      return {
        status: "failed",
        toolCallId: "unused",
        message: "unused",
        reused: false,
      };
    },
  };
}

async function waitFor(assertion: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (assertion()) {
      return;
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  throw new Error("Timed out waiting for the startup screen.");
}

test("selects one data root before loading the main TUI", async () => {
  const selectedPaths: string[] = [];
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={async (candidate) => {
        selectedPaths.push(candidate.path);
        return runtime();
      }}
    />,
  );
  try {
    expect(view.lastFrame()).toContain("首次运行，请选择 daijob 数据保存位置");
    expect(view.lastFrame()).toContain("› 用户全局目录 （将创建）");
    view.stdin.write(keys.down);
    await waitFor(() => view.lastFrame()?.includes("› 当前项目目录 （将创建）") === true);
    view.stdin.write(keys.right);
    await waitFor(() => view.lastFrame()?.includes("启动后的会话") === true);
    expect(selectedPaths).toEqual(["D:\\Project\\demo\\.daijob"]);
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test.each([false, true])(
  "enters the main Agent UI without LLM configuration (existing root: %s)",
  async (existingRoot) => {
    const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-startup-offline-"));
    const homeDirectory = join(temporaryPath, "home");
    const currentDirectory = join(temporaryPath, "project");
    const dataRootPath = join(currentDirectory, ".daijob");
    let configurationReads = 0;
    let view: ReturnType<typeof render> | undefined;
    const loadConfig = () => {
      configurationReads += 1;
      return loadLlmConfig({});
    };
    try {
      if (existingRoot) {
        await createApplicationRuntime(undefined, { dataRootPath, loadConfig });
      }
      const discovered = await discoverDataRoots({ homeDirectory, currentDirectory });
      view = render(
        <StartupApp
          selection={discovered}
          loadRuntime={(candidate) =>
            createApplicationRuntime(undefined, { dataRootPath: candidate.path, loadConfig })
          }
        />,
      );
      if (!existingRoot) {
        await waitFor(() => view?.lastFrame()?.includes("用户全局目录") === true);
        view.stdin.write(keys.down);
        await waitFor(() => view?.lastFrame()?.includes("› 当前项目目录") === true);
        view.stdin.write(keys.enter);
      }
      await waitFor(() => view?.lastFrame()?.includes("今天想准备什么？") === true);
      expect(configurationReads).toBe(0);
      expect(view.frames.join("\n")).not.toContain("LLM 配置不完整");
      expect(view.lastFrame()).toContain("任务捷径");
      await expect(access(join(dataRootPath, "manifest.json"))).resolves.toBeUndefined();
      await expect(access(join(homeDirectory, ".daijob"))).rejects.toMatchObject({
        code: "ENOENT",
      });

      expect(configurationReads).toBe(0);
      view.stdin.write("你好");
      await waitFor(() => view?.lastFrame()?.includes("你好") === true);
      view.stdin.write(keys.enter);
      await waitFor(() => view?.lastFrame()?.includes("尚未配置模型") === true);
      expect(configurationReads).toBe(1);
      expect(view.frames.join("\n")).not.toMatch(/启动遇到问题|LlmConfigError|file:\/\/\//);
      expect(view.frames.join("\n")).not.toContain("DAIJOB_MODEL");
      await waitFor(() => view?.lastFrame()?.includes("配置名称：") === true);
      view.stdin.write(keys.escape);
      await waitFor(() => view?.lastFrame()?.includes("已取消配置") === true);
      expect(view.lastFrame()).toContain("你好");
      view.stdin.write("\u007f");
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      view.stdin.write("\u007f");
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      view.stdin.write("/help");
      await waitFor(() => view?.lastFrame()?.includes("/help") === true);
      view.stdin.write(keys.enter);
      await waitFor(() => view?.lastFrame()?.includes("常用操作") === true);
      expect(configurationReads).toBe(1);
    } finally {
      view?.unmount();
      view?.cleanup();
      await rm(temporaryPath, { force: true, recursive: true });
    }
  },
);

test("shows a recoverable error when the selected root cannot be opened", async () => {
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={async () => {
        throw new DataStoreError({ code: "io-error", message: "没有写入权限" });
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("用户全局目录") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("启动遇到问题：没有写入权限") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("用户全局目录 （将创建）") === true);
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("contains synchronous configuration errors from the startup input callback and allows retry", async () => {
  let attempts = 0;
  let exits = 0;
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={() => {
        attempts += 1;
        if (attempts === 1) {
          loadLlmConfig({});
        }
        return Promise.resolve(runtime());
      }}
      onExit={() => {
        exits += 1;
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("用户全局目录") === true);
    expect(() => view.stdin.write(keys.enter)).not.toThrow();
    await waitFor(() => view.lastFrame()?.includes("未设置 DAIJOB_MODEL") === true);
    expect(exits).toBe(0);
    expect(view.lastFrame()).toContain("按 Enter 返回选择");
    expect(view.frames.join("\n")).not.toMatch(/LlmConfigError|file:\/\/\/|\bat loadLlmConfig/);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("↑↓ 选择") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("启动后的会话") === true);
    expect(attempts).toBe(2);
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("keeps automatic data-root startup failures in the TUI without duplicate loading", async () => {
  let attempts = 0;
  const view = render(
    <StartupApp
      selection={{
        kind: "automatic",
        candidate: selection.candidates[0]!,
        candidates: selection.candidates,
      }}
      loadRuntime={() => {
        attempts += 1;
        if (attempts === 1) {
          loadLlmConfig({});
        }
        return Promise.resolve(runtime());
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("未设置 DAIJOB_MODEL") === true);
    expect(view.lastFrame()).toContain("按 Enter 重试");
    expect(attempts).toBe(1);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("启动后的会话") === true);
    expect(attempts).toBe(2);
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("does not render raw unknown startup errors or their causes", async () => {
  const secret = "sk-test-must-not-render";
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={() => {
        throw new Error(`provider body: ${secret}`, { cause: new Error(secret) });
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("用户全局目录") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("暂时无法完成操作") === true);
    expect(view.frames.join("\n")).not.toContain(secret);
    expect(view.frames.join("\n")).not.toContain("provider body");
  } finally {
    view.unmount();
    view.cleanup();
  }
});

test("renders useful data-root guidance without an interactive terminal", () => {
  const output = renderToString(<DataRootChoiceSummary selection={selection} />);
  expect(output).toContain("首次运行需要选择数据目录");
  expect(output).toContain("用户全局目录：C:\\Users\\demo\\.daijob");
  expect(output).toContain("请在交互式终端运行 daijob 完成选择");
});

test("exits startup on a single cancel key", async () => {
  let exits = 0;
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={async () => runtime()}
      onExit={() => {
        exits++;
      }}
    />,
  );
  try {
    view.stdin.write(keys.escape);
    await waitFor(() => exits === 1);
  } finally {
    view.unmount();
    view.cleanup();
  }
});
