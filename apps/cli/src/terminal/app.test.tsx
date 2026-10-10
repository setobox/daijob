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

describe("compact local profile forms", () => {
  it.each([
    ["personal", ["姓名值"], { field: "name", value: "姓名值" }],
    ["employment", ["公司", "工程师", "任职描述"], { employer: "公司", role: "工程师" }],
    [
      "project",
      ["项目", "开发", "本人贡献", "团队成果"],
      { name: "项目", contribution: "本人贡献" },
    ],
    ["skill", ["技能", "自评"], { name: "技能", selfAssessment: "自评" }],
  ] as const)(
    "saves %s using real storage and keyboard without a model",
    async (type, values, content) => {
      const app = await screen();
      await app.key(`/${type}`);
      await app.key("\u0013");
      if (type === "personal") await app.key("\r");
      for (const [i, value] of values.entries()) {
        await app.key(value);
        if (i < values.length - 1) await app.key("\u001b[B");
      }
      expect(app.lastFrame()).toContain(values[0]);
      await app.key("\u0013");
      expect(store.listFacts()[0]?.content).toMatchObject(content);
      expect(app.lastFrame()).toContain("已保存");
    },
  );
  it("keeps all fields on validation/write failure and exposes revision conflicts without overwriting", async () => {
    const fact = store.saveManual({ type: "project", name: "原项目", contribution: "原贡献" });
    const app = await screen();
    await app.key("/me");
    await app.key("\u0013");
    await app.key("\u001b[F");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("草稿");
    store.saveManual({ type: "project", name: "最新项目", contribution: "最新贡献" }, fact);
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("资料已变更");
    expect(app.lastFrame()).toContain("原项目草稿");
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("最新项目");
    expect(app.lastFrame()).toContain("原贡献");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("原项目草稿");
    expect(store.getFact(fact.id)?.revision).toBe(2);
  });
  it("preserves independent drafts across pages and cancels only the chosen form", async () => {
    const app = await screen();
    await app.key("/project");
    await app.key("\u0013");
    await app.key("项目草稿");
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/skill");
    await app.key("\u0013");
    await app.key("技能草稿");
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/project");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("项目草稿");
    await app.resize(24, 12);
    expect(app.lastFrame()?.split("\n").length).toBeLessThanOrEqual(12);
    expect(app.lastFrame()).toContain("保存修改");
    await app.resize(80, 24);
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("贡献");
    const fail = vi.spyOn(store, "saveManual").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("保存失败，输入已保留");
    expect(app.lastFrame()).toContain("项目草稿");
    fail.mockRestore();
    await app.key("\u0013");
    expect(store.listFacts()).toHaveLength(1);
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/skill");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("技能草稿");
    await app.mouse({ kind: "click", x: 13, y: 17 });
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/skill");
    await app.key("\u0013");
    expect(app.lastFrame()).not.toContain("技能草稿");
  });
  it("focuses invalid fields and never saves a multiline paste as a command", async () => {
    const app = await screen();
    await app.key("/skill");
    await app.key("\u0013");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("请填写有效的名称");
    await app.key("测试");
    await app.key("\r");
    await app.key(paste("仅自评\n/quit\n不执行"));
    expect(store.listFacts()).toHaveLength(0);
    await app.key("\u0013");
    expect(store.listFacts()[0]?.content).toMatchObject({
      selfAssessment: "仅自评\n/quit\n不执行",
    });
  });
});
