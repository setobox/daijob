import { render } from "ink";
import type { ReadStream, WriteStream } from "node:tty";
import { expect, test, vi } from "vite-plus/test";
import stringWidth from "string-width";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";
import { ProviderWizard } from "../src/tui/provider-wizard.js";
import { ProviderService } from "../src/providers/service.js";
import { LocalDataStore } from "../src/storage/index.js";
import { App, type AppProps } from "../src/tui/app.js";
import { TerminalInput, TerminalScreen } from "./terminal-screen.js";

function props(): AppProps {
  const timestamp = "2026-09-01T00:00:00.000Z";
  return {
    initialSessionId: "test",
    initialSessions: [
      {
        id: "test",
        kind: "agent",
        title: "测试会话",
        createdAt: timestamp,
        updatedAt: timestamp,
        turns: [],
        contents: [],
        toolInvocations: [],
      },
    ],
    getConversation() {
      return {
        sessionId: "test",
        async *run() {
          yield { type: "message.completed", text: "已回复" };
        },
      };
    },
    async executeCommand() {
      throw new Error("unused");
    },
    async executeSlashCommand() {
      throw new Error("unused");
    },
    async resolveInteraction() {
      throw new Error("unused");
    },
  };
}

test.each([
  [80, 24],
  [36, 18],
  [24, 12],
])("real terminal %s x %s has a bordered, aligned, blinking input", async (columns, rows) => {
  const stdout = new TerminalScreen(columns, rows);
  const stdin = new TerminalInput();
  const view = render(<App {...props()} />, {
    stdout: stdout as unknown as WriteStream,
    stdin: stdin as unknown as ReadStream,
    stderr: stdout as unknown as WriteStream,
    interactive: true,
    alternateScreen: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  try {
    await view.waitUntilRenderFlush();
    await vi.waitFor(() => expect(stdout.visible).toBe(true));
    await view.waitUntilRenderFlush();
    const inputRow = stdout.lines.findLastIndex((line) => line.includes("│ ›"));
    expect(inputRow).toBeGreaterThan(0);
    expect(stdout.y).toBe(inputRow);
    expect(stdout.x).toBe(stdout.lines[inputRow]!.indexOf("›") + 2);
    expect(stdout.lines[inputRow - 1]).toContain("╭");
    expect(stdout.lines[inputRow + 1], stdout.lines.join("\n")).toContain("╰");
    expect(stdout.blinking).toBe(true);
    expect(stdout.cursorShape).toBe(1);
    expect(stdout.scrolls).toBe(0);
    stdin.push("你好🙂");
    await vi.waitFor(() => expect(stdout.lines.join("\n")).toContain("你好🙂"));
    await view.waitUntilRenderFlush();
    const line = stdout.lines[stdout.y]!;
    expect(stdout.x).toBe(stringWidth(line.slice(0, line.indexOf("你好🙂"))) + 6);
    const endX = stdout.x;
    stdin.push("\u001b[D");
    await vi.waitFor(() => expect(stdout.x).toBe(endX - 2));
    expect(stdout.lines[stdout.y]).toContain("你好🙂");
    await view.waitUntilRenderFlush();
    const writeCount = stdout.writes.length;
    await new Promise<void>((resolve) => setTimeout(resolve, 150));
    expect(stdout.writes).toHaveLength(writeCount); // Blinking is native, not a redraw timer.
    stdin.push("\t");
    await vi.waitFor(() => expect(stdout.visible).toBe(false));
    expect(stdout.cursorShape).toBe(0);
  } finally {
    view.unmount();
    view.cleanup();
    stdin.destroy();
    stdout.destroy();
  }
});

test("multi-line and long CJK paste scroll inside the border without moving the footer", async () => {
  const stdout = new TerminalScreen(36, 18);
  const stdin = new TerminalInput();
  const view = render(<App {...props()} />, {
    stdout: stdout as unknown as WriteStream,
    stdin: stdin as unknown as ReadStream,
    stderr: stdout as unknown as WriteStream,
    interactive: true,
    alternateScreen: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  try {
    await view.waitUntilRenderFlush();
    await vi.waitFor(() => expect(stdout.blinking).toBe(true));
    stdin.push(`\u001b[200~第一行\n${"中文🙂".repeat(40)}\n最后一行\u001b[201~`);
    await vi.waitFor(() => expect(stdout.lines.join("\n")).toContain("最后一行"));
    await view.waitUntilRenderFlush();
    expect(stdout.lines[stdout.y]).toContain("最后一行");
    const borderBottom = stdout.lines.findLastIndex((line) => line.includes("╰"));
    expect(stdout.y).toBeLessThan(borderBottom);
    expect(stdout.lines.join("\n")).toContain("Ctrl+C 退出");
    expect(stdout.scrolls).toBe(0);
    expect(stdout.writes.join("")).not.toContain("\u001b[7m");
    stdout.resize(28, 15);
    await view.waitUntilRenderFlush();
    await vi.waitFor(() => expect(stdout.lines[stdout.y]).toContain("最后一行"));
    expect(stdout.lines.every((line) => stringWidth(line) <= 28)).toBe(true);
    expect(stdout.y).toBeLessThan(stdout.lines.findLastIndex((line) => line.includes("╰")));
    const resizedY = stdout.y;
    stdin.push("\u001b[D");
    await view.waitUntilRenderFlush();
    expect(stdout.y).toBe(resizedY);
  } finally {
    view.unmount();
    view.cleanup();
    stdin.destroy();
    stdout.destroy();
  }
});

test("provider inputs use the plain native cursor and restore the default on unmount", async () => {
  const stdout = new TerminalScreen(70, 24);
  const stdin = new TerminalInput();
  const service = new ProviderService(
    new LocalDataStore(join(tmpdir(), `daijob-cursor-${randomUUID()}`)),
    {},
  );
  const view = render(<ProviderWizard service={service} onClose={() => {}} />, {
    stdout: stdout as unknown as WriteStream,
    stdin: stdin as unknown as ReadStream,
    stderr: stdout as unknown as WriteStream,
    interactive: true,
    alternateScreen: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  try {
    await vi.waitFor(() => expect(stdout.lines.join("\n")).toContain("1 / 5 · 名称"));
    await view.waitUntilRenderFlush();
    expect(stdout.lines[stdout.y]).toContain(">");
    expect(stdout.blinking).toBe(true);
    expect(stdout.lines[stdout.y + 1]).toContain("─");
    view.unmount();
    expect(stdout.cursorShape).toBe(0);
  } finally {
    view.unmount();
    view.cleanup();
    stdin.destroy();
    stdout.destroy();
  }
});
