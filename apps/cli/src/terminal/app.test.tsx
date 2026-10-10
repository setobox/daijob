import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
    await app.key("\r");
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
    await app.key("\r");
    await app.key("草稿技能");
    await app.key("\u001b");
    await app.key("/me");
    await app.key("\r");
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
    await app.key("\r");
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
      await app.key("\r");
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
    await app.key("\r");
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
    await app.key("\r");
    await app.key("项目草稿");
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/skill");
    await app.key("\r");
    await app.key("技能草稿");
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/project");
    await app.key("\r");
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
    await app.key("\r");
    expect(app.lastFrame()).toContain("技能草稿");
    await app.mouse({ kind: "click", x: 13, y: 17 });
    await app.mouse({ kind: "click", x: 3, y: 1 });
    await app.key("/skill");
    await app.key("\r");
    expect(app.lastFrame()).not.toContain("技能草稿");
  });
  it("focuses invalid fields and never saves a multiline paste as a command", async () => {
    const app = await screen();
    await app.key("/skill");
    await app.key("\r");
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

async function chooseCommand(app: Awaited<ReturnType<typeof screen>>, id: string) {
  await app.key("\u0010");
  const { commands } = await import("./commands.ts");
  await app.key("\u001b[A".repeat(commands.length));
  const index = commands.findIndex((item) => item.id === id);
  for (let i = 0; i < index; i++) await app.key("\u001b[B");
  await app.key("\r");
}
describe("chat input and temporary conversation", () => {
  it("uses Enter to send, Ctrl+J and Shift+Enter to add lines, and keeps an unconfigured message", async () => {
    const app = await screen();
    await app.key("第一行");
    await app.key("\n");
    await app.key("第二行");
    await app.key("\u001b[13;2u");
    await app.key("第三行");
    expect(app.lastFrame()).toContain("第一行\n");
    await app.key("\r");
    expect(app.lastFrame()).toContain("未配置模型；输入已保留");
    expect(app.lastFrame()).toContain("第三行");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("folds pasted commands, edits full content, sends full text only in explicit simulation", async () => {
    const app = await screen();
    const text = "一\n二\n三\n四\n五\n/quit";
    await app.key(paste(text));
    expect(app.lastFrame()).toContain("[Pasted text #1 +6 lines]");
    expect(store.listFacts()).toHaveLength(0);
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("长文本编辑");
    await app.key("末尾");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("Pasted text");
    await chooseCommand(app, "demo-send");
    await app.tick(60);
    expect(app.lastFrame()).toContain("/quit末尾");
    expect(app.lastFrame()).not.toContain("Pasted text");
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key("草稿");
    await app.key("\u001b[A");
    expect(app.lastFrame()).toContain("Pasted text");
  });
  it("positions a text click at a whole Chinese/emoji glyph", async () => {
    const app = await screen();
    await app.key("中👩‍💻文");
    await app.mouse({ kind: "click", x: 6, y: 21 });
    await app.key("插");
    expect(app.lastFrame()).toContain("中插👩‍💻文");
  });
  it("splits a business page in half, summarizes completion, and keeps active reading expanded", async () => {
    const app = await screen();
    await app.key("/me");
    await app.key("\r");
    await chooseCommand(app, "demo");
    expect(app.lastFrame()).toContain("── 对话");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("已完成 · 查看回复");
    expect(app.lastFrame()).not.toContain("── 对话");
    await chooseCommand(app, "demo");
    await app.tick(1700);
    await app.mouse({ kind: "wheel", x: 3, y: 16, direction: -1 });
    const before = app
      .lastFrame()
      ?.split("── 对话")[1]
      ?.split("─".repeat(20))[0]
      ?.replace(/生成中|已完成/g, "状态");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("── 对话");
    expect(
      app
        .lastFrame()
        ?.split("── 对话")[1]
        ?.split("─".repeat(20))[0]
        ?.replace(/生成中|已完成/g, "状态"),
    ).toBe(before);
  });
  it("background completion does not unfold another page, steal focus or clear drafts", async () => {
    const app = await screen();
    await app.key("/me");
    await app.key("\r");
    await chooseCommand(app, "demo");
    await app.mouse({ kind: "click", x: 15, y: 1 });
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key("保留后台草稿");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("待 P2 实现");
    expect(app.lastFrame()).toContain("保留后台草稿");
    expect(app.lastFrame()).not.toContain("── 对话");
    await app.key("继续");
    expect(app.lastFrame()).toContain("保留后台草稿继续");
  });
});

function captureFrame(
  app: Awaited<ReturnType<typeof screen>>,
  name: string,
  columns: number,
  rows: number,
) {
  const frame = app.lastFrame() ?? "";
  expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
  expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
    columns,
  );
  if (process.env.DAIJOB_CAPTURE_DIR) {
    mkdirSync(process.env.DAIJOB_CAPTURE_DIR, { recursive: true });
    writeFileSync(
      join(process.env.DAIJOB_CAPTURE_DIR, `${name}-${columns}x${rows}.json`),
      JSON.stringify({ columns, rows, frame }, null, 2),
    );
  }
}
it.each([
  [120, 36],
  [80, 24],
  [60, 18],
  [24, 12],
])("renders readable profile and conversation frames at %ix%i", async (columns, rows) => {
  const app = await screen();
  await app.resize(columns, rows);
  captureFrame(app, "home", columns, rows);
  await app.key("/project");
  await app.key("\r");
  await app.key("招聘管理系统👩‍💻");
  await app.key("\r");
  await app.key("前端开发");
  await app.key("\r");
  await app.key("开发职位管理与候选人筛选模块");
  captureFrame(app, "form", columns, rows);
  await app.key("\u001b");
  await chooseCommand(app, "demo");
  await app.tick(700);
  captureFrame(app, "conversation", columns, rows);
});

async function clickText(app: Awaited<ReturnType<typeof screen>>, text: string) {
  const lines = (app.lastFrame() ?? "").split("\n");
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`Missing visible action ${text}\n${app.lastFrame()}`);
  const line = lines[y] ?? "";
  await app.mouse({ kind: "click", x: stringWidth(line.slice(0, line.indexOf(text))), y });
}
describe("generic interaction panel", () => {
  it("handles single, multiple, self-writing and 8 changes then confirms only the simulation", async () => {
    const app = await screen();
    await app.key("/demo-panel");
    await app.key("\r");
    expect(app.lastFrame()).toContain("本地测试面板");
    await app.key("\r");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("只突出真实贡献");
    await app.key("\n");
    await app.key("不补造事实");
    await app.key("\r");
    for (let i = 1; i <= 8; i++) {
      if (i === 2) {
        await app.key("\u001b[B");
        await app.key("\r");
        await app.key("\u0015");
        await app.key("本人编辑后的建议");
        await app.key("\r");
      } else if (i >= 6) {
        await app.key("\u001b[B");
        await app.key("\u001b[B");
        await app.key("\r");
      } else await app.key("\r");
    }
    expect(app.lastFrame()).toContain("保留 5 项修改");
    expect(app.lastFrame()).toContain("排除 3 项");
    expect(app.lastFrame()).toContain("本人编辑后的建议");
    expect(store.listFacts()).toHaveLength(0);
    await clickText(app, "确认模拟");
    await clickText(app, "返回页面");
    expect(app.lastFrame()).toContain("已完成（模拟）");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("keeps ordinary and discussion drafts separate and preserves progress through revised plans", async () => {
    const app = await screen();
    await app.key("普通草稿");
    await chooseCommand(app, "demo-panel");
    await app.key("\r");
    await clickText(app, "讨论");
    expect(app.lastFrame()).not.toContain("› 普通草稿");
    await app.key("讨论草稿");
    await chooseCommand(app, "demo-revise");
    expect(app.lastFrame()).toContain("新版本");
    await clickText(app, "返回问题");
    expect(app.lastFrame()).toContain("v2");
    await app.key("\u001b[D");
    expect(app.lastFrame()).toContain("✓ 项目选择与排序");
    await app.key("\u001b[C");
    expect(app.lastFrame()).toContain("内容变化，待核对");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("普通草稿");
    await chooseCommand(app, "demo-panel");
    await clickText(app, "讨论");
    expect(app.lastFrame()).toContain("讨论草稿");
  });
  it("isolates background mouse/keys, preserves text edits across switching and small windows", async () => {
    const app = await screen();
    await app.key("底部原草稿");
    await chooseCommand(app, "demo-panel");
    await app.mouse({ kind: "click", x: 9, y: 1 });
    expect(app.lastFrame()).toContain("本地测试面板");
    await app.key("\u001b[C");
    await app.key("\u001b[C");
    await app.key("未记录回答👩‍💻");
    await app.resize(20, 10);
    await app.key("不会输入");
    await app.resize(24, 12);
    expect(app.lastFrame()).toContain("未记录回答👩‍💻");
    await app.key("\u001b");
    await app.key("\u001b[D");
    await app.key("\u001b[C");
    await clickText(app, "编辑回答");
    expect(app.lastFrame()).toContain("未记录回答👩‍💻");
    await app.resize(100, 24);
    await app.key("\u001b");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("底部原草稿");
    expect(app.lastFrame()).not.toContain("不会输入");
  });
  it("blocks incomplete final submission and separates returning from abandoning", async () => {
    const app = await screen();
    await app.key("/demo-panel");
    await app.key("\r");
    await app.key("\u0013");
    await clickText(app, "确认模拟");
    expect(app.lastFrame()).toContain("仍有待回答");
    await clickText(app, "放弃本次计划");
    expect(app.lastFrame()).toContain("放弃整份计划？");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("确认模拟");
    await clickText(app, "放弃本次计划");
    await clickText(app, "确认放弃");
    expect(app.lastFrame()).toContain("已放弃");
    expect(store.listFacts()).toHaveLength(0);
  });
  it.each([
    [120, 36],
    [80, 24],
    [60, 18],
    [24, 12],
  ])("keeps question navigation and final actions within %ix%i", async (columns, rows) => {
    const app = await screen();
    await app.resize(columns, rows);
    await app.key("/demo-panel");
    await app.key("\r");
    captureFrame(app, "panel", columns, rows);
    await app.key("\u0013");
    captureFrame(app, "summary", columns, rows);
    expect(app.lastFrame()).toContain("确认模拟");
    expect(app.lastFrame()).toContain("放弃本次计划");
  });
});

it("keeps a live form and conversation usable together at minimum size", async () => {
  const app = await screen();
  await app.resize(24, 12);
  await app.key("/project");
  await app.key("\r");
  await app.key("最小项目");
  await chooseCommand(app, "demo");
  captureFrame(app, "form-conversation", 24, 12);
  expect(app.lastFrame()).toContain("保存修改");
  await app.key("\r");
  await app.key("\r");
  await app.key("本人贡献");
  await app.key("\u0013");
  expect(store.listFacts()[0]?.content).toMatchObject({
    name: "最小项目",
    contribution: "本人贡献",
  });
});
it("returns from an expanded source to the same panel question and selection", async () => {
  const app = await screen();
  await app.key("/demo-panel");
  await app.key("\r");
  await app.key("\u001b[C");
  await app.key("\u001b[C");
  await app.key("\u001b");
  await app.key("\u001b[C");
  await clickText(app, "查看来源片段");
  expect(app.lastFrame()).toContain("原文片段");
  await app.key("\u001b");
  expect(app.lastFrame()).toContain("修改 1：精简项目表述");
  expect(app.lastFrame()).toContain("接受建议");
});

it("keeps the selected business action when a completed reply inserts its summary", async () => {
  const app = await screen();
  await app.key("/me");
  await app.key("\r");
  await chooseCommand(app, "demo");
  await app.key("\u001b[H");
  await app.key("\u001b[B");
  await app.key("\u001b[B");
  expect(app.lastFrame()).toContain("› 新增任职");
  await app.tick(5000);
  await app.key("\r");
  expect(app.lastFrame()).toContain("新增任职 · 未保存");
});

it("executes a form button on the first click while chat has focus", async () => {
  const app = await screen();
  await app.key("/skill");
  await app.key("\r");
  await app.key("一次点击");
  await app.key("\r");
  await app.key("自评");
  await app.mouse({ kind: "click", x: 4, y: 21 });
  await app.key("聊天草稿");
  await clickText(app, "保存修改");
  expect(store.listFacts()[0]?.content).toMatchObject({ name: "一次点击", selfAssessment: "自评" });
  expect(app.lastFrame()).toContain("聊天草稿");
});
it("locates a long-text click in the manually scrolled viewport", async () => {
  const app = await screen();
  await app.key(
    paste(Array.from({ length: 20 }, (_, i) => `行${String(i + 1).padStart(2, "0")}`).join("\n")),
  );
  await app.key("\u000f");
  await app.mouse({ kind: "wheel", x: 3, y: 3, direction: -1 });
  await app.mouse({ kind: "click", x: 2, y: 3 });
  await app.key("X");
  expect(app.lastFrame()).toContain("X行02");
});
