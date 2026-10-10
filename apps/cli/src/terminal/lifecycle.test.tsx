import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { act, useEffect, type ReactNode } from "react";
import { Box, render, useApp } from "ink";
import { expect, it, vi } from "vite-plus/test";
import { App } from "./app.tsx";
import { EditorView } from "./editor-view.tsx";
import { editor } from "./editor.ts";
import { ProfileStore } from "../features/profile/store.ts";
import { runTerminal } from "./session.tsx";
import { mouseEnable, mouseDisable } from "./mouse.ts";
import { workspaceLayout } from "./layout.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
function Fail() {
  const { exit } = useApp();
  useEffect(() => {
    exit(new Error("injected failure"));
  }, [exit]);
  return null;
}
async function mount(node: ReactNode, options: Parameters<typeof render>[1]) {
  let app: ReturnType<typeof render> | undefined;
  await act(async () => {
    app = render(node, options);
  });
  if (!app) throw new Error("render did not create an instance");
  return app;
}
function streams() {
  const stdout = Object.assign(new PassThrough(), { columns: 80, rows: 24, isTTY: true });
  const stderr = new PassThrough();
  const setRawMode = vi.fn();
  const stdin = Object.assign(new PassThrough(), { isTTY: true, setRawMode, ref() {}, unref() {} });
  let output = "";
  stdout.setEncoding("utf8");
  stdout.on("data", (chunk: string) => {
    output += chunk;
  });
  return {
    stdout,
    stderr,
    stdin,
    setRawMode,
    output: () => output,
    options: {
      stdout,
      stderr,
      stdin,
      interactive: true,
      alternateScreen: true,
      patchConsole: false,
    },
  };
}

it("positions the IME cursor at the current Chinese/emoji text in the same frame", async () => {
  const tty = streams();
  const app = await mount(
    <EditorView value={editor("中文👩‍💻")} columns={80} rows={3} top={0} active />,
    tty.options,
  );
  try {
    await act(async () => {});
    await app.waitUntilRenderFlush();
    expect(tty.output()).toContain("\u001b[7G\u001b[?25h");
    await act(async () => {
      app.rerender(<EditorView value={editor("中")} columns={80} rows={3} top={0} active />);
    });
    await app.waitUntilRenderFlush();
    expect(tty.output()).toContain("\u001b[3G\u001b[?25h");
    await act(async () => {
      app.rerender(
        <Box height={24} flexDirection="column">
          <Box height={16} />
          <EditorView value={editor("中文👩‍💻")} columns={78} rows={4} left={1} top={16} active />
          <Box flexGrow={1} />
        </Box>,
      );
    });
    await app.waitUntilRenderFlush();
    // Full 24-row frame: move from row 24 to row 17, then column 8.
    expect(tty.output()).toContain("\u001b[7A\u001b[8G\u001b[?25h");
  } finally {
    await act(async () => {
      app.unmount();
    });
    await app.waitUntilExit();
    app.cleanup();
  }
});

it.each(["normal", "ctrl-c", "error"])(
  "restores raw input, paste mode, cursor and primary screen on %s exit",
  async (mode) => {
    const directory = mkdtempSync(join(tmpdir(), "daijob-lifecycle-"));
    const store = new ProfileStore(directory);
    const tty = streams();
    const app = await mount(<App store={store} />, tty.options);
    try {
      await act(async () => {});
      await app.waitUntilRenderFlush();
      expect(tty.output()).toContain("\u001b[?1049h");
      expect(tty.output()).toContain("\u001b[?2004h");
      expect(tty.setRawMode).toHaveBeenCalledWith(true);
      const completion = app.waitUntilExit().then(
        () => "resolved",
        () => "rejected",
      );
      await act(async () => {
        if (mode === "error")
          app.rerender(
            <>
              <App store={store} />
              <Fail />
            </>,
          );
        else tty.stdin.write(mode === "ctrl-c" ? "\u0003" : "/quit");
      });
      if (mode === "normal")
        await act(async () => {
          tty.stdin.write("\r");
        });
      expect(await completion).toBe(mode === "error" ? "rejected" : "resolved");
      expect(tty.output()).toContain("\u001b[?2004l");
      expect(tty.output()).toContain("\u001b[?1049l");
      expect(tty.output()).toContain("\u001b[?25h");
      expect(tty.setRawMode).toHaveBeenLastCalledWith(false);
    } finally {
      await act(async () => {
        app.unmount();
      });
      app.cleanup();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

it.each(["SIGTERM", "uncaughtException", "unhandledRejection"])(
  "cleans up session listeners and preserves %s outcomes",
  async (event) => {
    const directory = mkdtempSync(join(tmpdir(), "daijob-session-"));
    const store = new ProfileStore(directory);
    const tty = streams();
    const events = new EventEmitter();
    let completion: Promise<string> = Promise.resolve("not-started");
    try {
      await act(async () => {
        completion = runTerminal(store, tty.options, events).then(
          () => "resolved",
          (error) => (error instanceof Error ? error.message : "unknown"),
        );
      });
      await act(async () => {
        events.emit(event, new Error("session failure"));
      });
      expect(await completion).toBe(event === "SIGTERM" ? "resolved" : "session failure");
      expect(events.eventNames()).toEqual([]);
      expect(tty.output()).toContain(mouseEnable);
      expect(tty.output()).toContain(mouseDisable);
      expect(tty.stdin.listenerCount("data")).toBe(0);
      expect(tty.output()).toContain("\u001b[?1049l");
      expect(tty.setRawMode).toHaveBeenLastCalledWith(false);
    } finally {
      await act(async () => {
        events.emit("SIGTERM");
      });
      await completion;
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

it.each(["q", "\u0003"])(
  "routes mixed mouse/paste packets and restores mouse mode on %j",
  async (quit) => {
    const directory = mkdtempSync(join(tmpdir(), "daijob-mouse-session-"));
    const store = new ProfileStore(directory);
    const tty = streams();
    const events = new EventEmitter();
    let completion: Promise<void> = Promise.resolve();
    const click = (x: number, y: number) => `\u001b[<0;${x + 1};${y + 1}M`;
    const paste = (text: string) => `\u001b[200~${text}\u001b[201~`;
    const send = async (text: string) => {
      await act(async () => {
        tty.stdin.write(text);
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
    };
    try {
      await act(async () => {
        completion = runTerminal(store, { ...tty.options, maxFps: 1000 }, events);
      });
      const layout = workspaceLayout(80, 24);
      await send(click(layout.editor.x, layout.editor.y) + paste("/skill"));
      await send("\r");
      await send(
        click(layout.content.x, layout.content.y + 2) +
          paste("真实协议自评") +
          click(layout.content.x, layout.content.y + 1) +
          paste("中文技能👩‍💻"),
      );
      await send(click(2, 17));
      expect(store.listFacts()[0]?.content).toMatchObject({
        name: "中文技能👩‍💻",
        selfAssessment: "真实协议自评",
      });
      await send(quit === "q" ? click(layout.editor.x, layout.editor.y) + paste("/quit") : quit);
      if (quit === "q") await send("\r");
      await completion;
      expect(tty.output()).toContain(mouseEnable);
      expect(tty.output()).toContain(mouseDisable);
      expect(tty.stdin.listenerCount("data")).toBe(0);
      expect(tty.setRawMode).toHaveBeenLastCalledWith(false);
    } finally {
      await act(async () => {
        events.emit("SIGTERM");
      });
      await completion;
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  },
);
