import { renderToString } from "ink";
import { render } from "ink-testing-library";
import { expect, test } from "vite-plus/test";
import type { ApplicationRuntime } from "../src/bootstrap.js";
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

test("shows a recoverable error when the selected root cannot be opened", async () => {
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={async () => {
        throw new Error("没有写入权限");
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("用户全局目录") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("无法打开数据目录：没有写入权限") === true);
    view.stdin.write(keys.enter);
    await waitFor(() => view.lastFrame()?.includes("用户全局目录 （将创建）") === true);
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

test("requires two exit keys on the startup selection", async () => {
  let exits = 0;
  const view = render(
    <StartupApp
      selection={selection}
      loadRuntime={async () => runtime()}
      onExit={() => {
        exits += 1;
      }}
    />,
  );
  try {
    await waitFor(() => view.lastFrame()?.includes("数据目录") === true);
    view.stdin.write(keys.ctrlC);
    await waitFor(() => view.lastFrame()?.includes("请再次按 Ctrl+C 退出") === true);
    expect(exits).toBe(0);
    view.stdin.write(keys.escape);
    await waitFor(() => view.lastFrame()?.includes("请再次按 Esc 退出") === true);
    expect(exits).toBe(0);
    view.stdin.write(keys.ctrlC);
    await waitFor(() => view.lastFrame()?.includes("请再次按 Ctrl+C 退出") === true);
    expect(exits).toBe(0);
    view.stdin.write(keys.ctrlC);
    await waitFor(() => exits === 1);
  } finally {
    view.unmount();
    view.cleanup();
  }
});
