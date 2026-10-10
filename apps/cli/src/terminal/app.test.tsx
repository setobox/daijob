import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import stringWidth from "string-width";
import { App } from "./app.tsx";
import { ProfileStore } from "../features/profile/store.ts";
import type { MouseEvent } from "./mouse.ts";
import { workspaceLayout } from "./layout.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let directory: string;
let store: ProfileStore;
beforeEach(() => {
  vi.useFakeTimers();
  directory = mkdtempSync(join(tmpdir(), "daijob-ui-"));
  store = new ProfileStore(directory);
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  store.close();
  rmSync(directory, { recursive: true, force: true });
  vi.useRealTimers();
});
async function screen() {
  const mouseHandlers = new Set<(event: MouseEvent) => void>();
  const mouse = {
    subscribe(handler: (event: MouseEvent) => void) {
      mouseHandlers.add(handler);
      return () => {
        mouseHandlers.delete(handler);
      };
    },
  };
  let instance: ReturnType<typeof render> | undefined;
  await act(async () => {
    instance = render(<App store={store} mouse={mouse} />);
  });
  if (!instance) throw new Error("render did not create an instance");
  const app = instance;
  return {
    ...app,
    async mouse(event: MouseEvent) {
      await act(async () => {
        for (const handler of mouseHandlers) handler(event);
        await vi.advanceTimersByTimeAsync(30);
      });
    },
    async key(text: string) {
      await act(async () => {
        app.stdin.write(text);
        await vi.advanceTimersByTimeAsync(30);
      });
    },
    async tick(ms: number) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    },
    async resize(columns: number, rows: number) {
      await act(async () => {
        Object.defineProperty(app.stdout, "columns", { configurable: true, value: columns });
        Object.defineProperty(app.stdout, "rows", { configurable: true, value: rows });
        app.stdout.emit("resize");
        await vi.advanceTimersByTimeAsync(10);
      });
    },
  };
}
const paste = (text: string) => `\u001b[200~${text}\u001b[201~`;

describe("page shell", () => {
  it("starts in chat, keeps drafts across navigation and labels unavailable pages", async () => {
    const app = await screen();
    expect(app.lastFrame()).toContain("通用对话");
    await app.key("中文👩‍💻草稿");
    await app.mouse({ kind: "click", x: 9, y: 1 });
    expect(app.lastFrame()).toContain("新增基本信息");
    expect(app.lastFrame()).toContain("中文👩‍💻草稿");
    await app.mouse({ kind: "click", x: 15, y: 1 });
    expect(app.lastFrame()).toContain("待 P2 实现");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("中文👩‍💻草稿");
    expect(app.lastFrame()).not.toContain("焦点：");
    expect(app.lastFrame()).not.toContain("┌");
  });
  it.each([
    [120, 36],
    [80, 24],
    [60, 18],
    [24, 12],
  ])("fits %ix%i and restores state after a tiny window", async (columns, rows) => {
    const app = await screen();
    await app.key("保留👩‍💻");
    await app.resize(columns, rows);
    const frame = app.lastFrame() ?? "";
    expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
    expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
      columns,
    );
    if (columns < 40) expect(frame).toContain("更多");
    await app.resize(15, 8);
    expect(app.lastFrame()).toContain("请放大");
    await app.resize(columns, rows);
    expect(app.lastFrame()).toContain("保留👩‍💻");
  });
  it("opens details and exact source revisions and returns to list position", async () => {
    store.saveManual({ type: "skill", name: "Docker", selfAssessment: "仅自评" });
    const app = await screen();
    await app.key("/me");
    await app.key("\u0013");
    await app.key("\u001b[F");
    await app.key("\r");
    expect(app.lastFrame()).toContain("自评（不代表项目实践）");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\r");
    expect(app.lastFrame()).toContain("引用片段");
    await app.key("\u001b");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("› Docker");
  });
  it("isolates command overlay, retains form and input drafts, recalls without executing", async () => {
    const app = await screen();
    await app.key("/skill");
    await app.key("\u0013");
    await app.key("草稿技能");
    await app.key("\u001b");
    await app.key("/me");
    await app.key("\u0013");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("只有自评");
    await app.key("\u0013");
    expect(store.listFacts()[0]?.content).toMatchObject({
      name: "草稿技能",
      selfAssessment: "只有自评",
    });
    const layout = workspaceLayout(100, 24);
    await app.mouse({ kind: "click", x: layout.editor.x, y: layout.editor.y });
    await app.key("新草稿");
    await app.key("\u001b[A");
    expect(app.lastFrame()).toContain("历史 2/2");
    expect(app.lastFrame()).toContain("/me");
    await app.key("\u001b[B");
    expect(app.lastFrame()).toContain("新草稿");
    await app.key("\u0010");
    await app.key(paste("不能穿透"));
    await app.key("\u001b");
    expect(app.lastFrame()).not.toContain("不能穿透");
  });
  it("wheel scrolls only its viewport and does not steal input focus", async () => {
    const app = await screen();
    await app.key("/demo");
    await app.key("\u0013");
    await app.tick(5000);
    const layout = workspaceLayout(100, 24);
    await app.mouse({ kind: "wheel", x: layout.content.x, y: layout.content.y, direction: 1 });
    await app.key("仍在输入");
    expect(app.lastFrame()).toContain("仍在输入");
    expect(app.lastFrame()).not.toContain("通用对话 · 未配置模型");
  });
});
