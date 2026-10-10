import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import stringWidth from "string-width";
import { App } from "./app.tsx";
import { ProfileStore } from "../features/profile/store.ts";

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
  let instance: ReturnType<typeof render> | undefined;
  await act(async () => {
    instance = render(<App store={store} />);
  });
  if (!instance) throw new Error("render did not create an instance");
  const app = instance;
  return {
    ...app,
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

describe("terminal public interactions", () => {
  it("retains an unfinished form across very small terminal sizes", async () => {
    const app = await screen();
    await app.key("\u001b[Z");
    await app.key("/skill");
    await app.key("\u0013");
    await app.key("草稿技能");
    await app.resize(15, 8);
    expect(app.lastFrame()).toContain("请放大终端");
    await app.resize(80, 24);
    expect(app.lastFrame()).toContain("草稿技能");
    await app.key("\t");
    await app.key("仅自评");
    await app.key("\u0013");
    expect(store.listFacts()[0]?.content).toMatchObject({ name: "草稿技能" });
  });
  it("does not lose text when focus and typing arrive in one terminal read", async () => {
    const app = await screen();
    await app.key("\u001b[Z中文");
    expect(app.lastFrame()).toContain("焦点：输入");
    expect(app.lastFrame()).toContain("中文");
  });
  it("processes queued focus, form entry and save events against the latest screen", async () => {
    const app = await screen();
    await act(async () => {
      for (const input of ["\u001b[Z", "/skill", "\u0013", "Docker", "\t", "中文自评", "\u0013"])
        app.stdin.write(input);
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(store.listFacts()[0]?.content, app.lastFrame()).toEqual({
      type: "skill",
      name: "Docker",
      selfAssessment: "中文自评",
    });
    expect(app.lastFrame()).toContain("已保存技能自评");
  });
  it("isolates typed shortcuts, preserves multiline paste, completes and executes slash commands", async () => {
    const app = await screen();
    await app.key("\u001b[Z");
    expect(app.lastFrame()).toContain("焦点：输入");
    await app.key("qned");
    expect(app.lastFrame()).toContain("qned");
    expect(app.lastFrame()).toContain("未开始");
    await app.key(paste("\n中文职位\n/quit\n"));
    expect(app.lastFrame()).toContain("中文职位");
    expect(app.lastFrame()).toContain("焦点：输入");
    expect(store.listFacts()).toEqual([]);
    await app.key("\u0010");
    expect(app.lastFrame()).toContain("命令面板");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("焦点：输入");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("焦点：列表");
    await app.key("\u0010");
    await app.key("\r");
    expect(app.lastFrame()).toContain("新增基本信息");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("焦点：列表");
  });
  it("uses slash completion and the same action as command panel", async () => {
    const app = await screen();
    await app.key("\u001b[Z");
    await app.key("/sk");
    await app.key("\t");
    expect(app.lastFrame()).toContain("/skill");
    expect(app.lastFrame()).toContain("焦点：输入");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("新增技能自评");
    await app.key("Docker");
    await app.key("\t");
    await app.key(paste("了解命令\n尚无项目经验"));
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("已保存技能自评");
    expect(app.lastFrame()).toContain("焦点：输入");
    const fact = store.listFacts()[0]!;
    expect(fact.content).toEqual({
      type: "skill",
      name: "Docker",
      selfAssessment: "了解命令\n尚无项目经验",
    });
    await app.key("\u001b");
    await app.key("e");
    expect(app.lastFrame()).toContain("编辑技能自评");
    await app.key("\t");
    await app.key("，继续学习");
    await app.key("\u0013");
    expect(store.getFact(fact.id)?.revision).toBe(2);
    expect(store.getFact(fact.id, 1)?.content).toEqual(fact.content);
  });
  it.each([
    { command: "/personal", inputs: ["\t", "小明"] },
    { command: "/employment", inputs: ["公司", "\t", "开发"] },
    { command: "/project", inputs: ["工具", "\t", "\t", "实现界面"] },
  ])("saves $command without inventing optional fields", async ({ command, inputs }) => {
    const app = await screen();
    await app.key("\u001b[Z");
    await app.key(command);
    await app.key("\u0013");
    for (const input of inputs) await app.key(input);
    await app.key("\u0013");
    expect(store.listFacts()).toHaveLength(1);
    expect(app.lastFrame()).toContain("已保存");
  });
  it("keeps invalid form values for correction and cancels with no writes", async () => {
    const app = await screen();
    await app.key("\u001b[Z");
    await app.key("/project");
    await app.key("\u0013");
    await app.key("草稿");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("本人贡献");
    expect(app.lastFrame()).toContain("草稿");
    expect(store.listFacts()).toHaveLength(0);
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("焦点：输入");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("streams without changing focus, selection or user scroll; cancellation stops progress", async () => {
    const app = await screen();
    await app.resize(80, 18);
    await app.key("d");
    await app.key("\r");
    await app.tick(2200);
    await app.key("\u001b[6~");
    const position = app.lastFrame()?.match(/详情 · 行 (\d+)\//)?.[1];
    expect(Number(position)).toBeGreaterThan(1);
    await app.tick(500);
    expect(app.lastFrame()).toContain(`详情 · 行 ${position}/`);
    expect(app.lastFrame()).toContain("焦点：详情");
    await app.key("\u001b");
    await app.key("\r");
    expect(app.lastFrame()).toContain(`详情 · 行 ${position}/`);
    await app.key("\t");
    await app.key("输入草稿");
    await app.tick(300);
    expect(app.lastFrame()).toContain("焦点：输入");
    expect(app.lastFrame()).toContain("输入草稿");
    await app.key("\u0018");
    expect(app.lastFrame()).toContain("已取消");
    const cancelled = app.lastFrame();
    await app.tick(2000);
    expect(app.lastFrame()).toBe(cancelled);
  });
  it("preserves selected item and list position through overlays and resize", async () => {
    for (let i = 0; i < 30; i++)
      store.saveManual({ type: "project", name: `项目${i}`, contribution: "个人贡献" });
    const app = await screen();
    await app.resize(44, 16);
    await app.key("\u001b[6~");
    await app.key("\u001b[6~");
    const selection = app.lastFrame()?.match(/▶ 项目\d+/)?.[0];
    expect(selection).toBeTruthy();
    await app.key("\u0010");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain(selection);
    await app.key("\r");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain(selection);
    expect(
      app
        .lastFrame()
        ?.split("\n")
        .every((line) => stringWidth(line) <= 44),
    ).toBe(true);
    await app.resize(110, 32);
    expect(app.lastFrame()).toContain(selection);
    await app.resize(30, 12);
    expect(app.lastFrame()?.split("\n").length).toBeLessThanOrEqual(12);
    await app.resize(15, 8);
    expect(app.lastFrame()).toContain("请放大终端");
  });
});
