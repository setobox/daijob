import type { ProviderStream } from "../providers/compatible.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import stringWidth from "string-width";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { App } from "../../terminal/app.tsx";
import { ProfileStore } from "../profile/store.ts";
import { workspaceLayout } from "../../terminal/layout.ts";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { commands } from "../../terminal/commands.ts";
import { applicationFixture, confirmFixture } from "./testing.ts";
import type { Clipboard } from "../../terminal/clipboard.ts";
import { renderMarkdown } from "./markdown.ts";
vi.hoisted(() => {
  vi.stubEnv("FORCE_COLOR", "3");
  vi.stubEnv("NO_COLOR", undefined);
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const exportGate = vi.hoisted(() => ({ current: null as Promise<void> | null }));
vi.mock("./export.ts", async (original) => {
  const actual = await original<typeof import("./export.ts")>();
  return {
    ...actual,
    exportResume: async (options: Parameters<typeof actual.exportResume>[0]) => {
      if (exportGate.current) await exportGate.current;
      return actual.exportResume(options);
    },
  };
});
let path: string;
let store: ProfileStore;
beforeEach(() => {
  exportGate.current = null;
  vi.stubEnv("COLORTERM", "truecolor");
  vi.useFakeTimers();
  path = mkdtempSync(join(tmpdir(), "daijob-profile-page-"));
  store = new ProfileStore(path);
});
afterEach(async () => {
  await act(async () => cleanup());
  store.close();
  rmSync(path, { recursive: true, force: true });
  vi.useRealTimers();
});
async function screen(
  columns = 80,
  rows = 24,
  providerStream?: ProviderStream,
  clipboard?: Clipboard,
) {
  let instance: ReturnType<typeof render> | undefined;
  let listener: ((event: MouseEvent) => void) | undefined;
  await act(async () => {
    instance = render(
      <App
        store={store}
        {...(providerStream ? { providerStream } : {})}
        {...(clipboard ? { clipboard } : {})}
        mouse={{
          subscribe(handler) {
            listener = handler;
            return () => {
              listener = undefined;
            };
          },
        }}
      />,
    );
  });
  const app = instance!;
  await act(async () => {
    Object.defineProperty(app.stdout, "columns", { configurable: true, value: columns });
    Object.defineProperty(app.stdout, "rows", { configurable: true, value: rows });
    app.stdout.emit("resize");
    await vi.advanceTimersByTimeAsync(30);
  });
  const frame = () => stripVTControlCharacters(app.lastFrame() ?? "");
  async function key(text: string) {
    await act(async () => {
      app.stdin.write(text);
      await vi.advanceTimersByTimeAsync(30);
    });
  }
  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }
  async function settled(text: string) {
    for (let i = 0; i < 100 && !frame().includes(text); i++) {
      await act(async () => {
        await delay(10);
        await vi.advanceTimersByTimeAsync(30);
      });
    }
    expect(frame()).toContain(text);
  }
  async function mouse(event: MouseEvent) {
    await act(async () => {
      listener?.(event);
      await vi.advanceTimersByTimeAsync(30);
    });
  }
  async function command(id: string) {
    await key("\u0010");
    await key("\u001b[A".repeat(commands.length));
    const index = commands.findIndex((command) => command.id === id);
    expect(index).toBeGreaterThanOrEqual(0);
    if (index) await key("\u001b[B".repeat(index));
    await key("\r");
  }
  async function click(text: string, scroll = true) {
    const layout = workspaceLayout(columns, rows);
    for (let attempt = 0; attempt < 70; attempt++) {
      const lines = frame().split("\n");
      const y = lines.findIndex((line) => line.includes(text));
      if (y >= 0) {
        await mouse({
          kind: "click",
          x: stringWidth(lines[y]!.slice(0, lines[y]!.indexOf(text))),
          y,
        });
        return;
      }
      if (!scroll) break;
      await mouse({ kind: "wheel", x: layout.content.x, y: layout.content.y + 2, direction: 1 });
    }
    throw new Error(
      `Action not visible: ${text}\n${frame()}\nErrors: ${app.stderr.frames.join("\n")}`,
    );
  }
  async function home() {
    await key("\u001b[H");
  }
  function capture(name: string, theme = "dark") {
    expect(frame().split("\n").length).toBeLessThanOrEqual(rows);
    expect(
      frame()
        .split("\n")
        .every((line) => stringWidth(line) <= columns),
    ).toBe(true);
    expect(app.stderr.frames).toEqual([]);
    if (process.env.DAIJOB_CAPTURE_DIR) {
      mkdirSync(process.env.DAIJOB_CAPTURE_DIR, { recursive: true });
      writeFileSync(
        join(process.env.DAIJOB_CAPTURE_DIR, `resume-${name}-${theme}-${columns}x${rows}.json`),
        JSON.stringify({ columns, rows, theme, frame: app.lastFrame() }, null, 2),
      );
    }
  }
  return { app, frame, key, tick, settled, mouse, command, click, home, capture, columns, rows };
}
it.each([
  [120, 36, "dark"],
  [80, 24, "light"],
  [60, 18, "dark"],
  [24, 12, "light"],
] as const)(
  "exports safely and recovers after same-name failure at %ix%i %s",
  async (columns, rows, theme) => {
    const output = join(path, "中文 输出目录");
    mkdirSync(output);
    const fact = store.saveManual({
      type: "project",
      name: "工具",
      contribution: "本人开发 Vue 页面",
    });
    let resume = store.createResume("投递样本");
    resume = store.editResume(resume.id, resume.revision, {
      kind: "add",
      fact,
      part: "contribution",
    });
    resume = confirmFixture(store, resume);
    const copies: string[] = [];
    const app = await screen(columns, rows, undefined, {
      read: async () => "",
      write: async (text) => {
        copies.push(text);
      },
    });
    await app.command("settings");
    await app.click(theme === "light" ? "浅色" : "深色");
    await app.command("resume");
    await app.click("投递样本 ·");
    await app.click("预览正文");
    await app.click("导出");
    app.capture("export-form", theme);
    await app.key("\u0001");
    await app.key("投递 简历.md");
    await app.key("\u000e");
    await app.key("\u0001");
    await app.key(output);
    writeFileSync(join(output, "投递 简历.md"), "同名原文");
    await app.key("\u0013");
    await app.settled("同名");
    app.capture("export-error", theme);
    expect(readFileSync(join(output, "投递 简历.md"), "utf8")).toBe("同名原文");
    await app.key("\u000e");
    await app.key("\u0001");
    await app.key("新简历.md");
    await app.key("\u0013");
    await app.settled("已完成");
    app.capture("export-success", theme);
    await app.click("复制路径");
    expect(copies).toEqual([join(output, "新简历.md")]);
    expect(readFileSync(join(output, "新简历.md"), "utf8")).toBe(renderMarkdown(resume));
    expect(readdirSync(output).sort()).toEqual(["投递 简历.md", "新简历.md"].sort());
    expect(store.getResume(resume.id)).toEqual(resume);
    await app.key("\u001b");
    expect(app.frame()).toContain("本人开发");
    app.capture("export-return", theme);
  },
);
it("creates, selects granular materials and edits only the resume", async () => {
  const fact = store.saveManual({
    type: "project",
    name: "页面",
    contribution: "本人使用 Vue 开发",
  });
  const app = await screen();
  await app.command("resume");
  await app.click("新建通用方案");
  await app.click("添加条目");
  await app.click("本人使用 Vue 开发");
  await app.click("返回编排");
  await app.click("当前 · 页面");
  await app.click("编辑表述");
  await app.key("\u0001");
  await app.key("精简表述");
  await app.key("\u0013");
  expect(store.listResumes()[0]?.plan.entries[0]?.text).toBe("精简表述");
  expect(store.getFact(fact.id)).toEqual(fact);
  await app.click("锁定");
  expect(store.listResumes()[0]?.plan.entries[0]?.locked).toBe(true);
  await app.click("查看来源");
  expect(app.frame()).toContain("本人使用 Vue 开发");
});
it("confirms every final expression through the explicit final summary without a model", async () => {
  const fact = store.saveManual({ type: "project", name: "页面", contribution: "本人编写页面" });
  const app = await screen();
  await app.command("resume");
  await app.click("新建通用方案");
  await app.click("添加条目");
  await app.click("本人编写页面");
  await app.click("返回编排");
  await app.click("核对全部最终正文");
  expect(app.frame()).toContain("本人贡献：本人编写页面");
  await app.click("接受建议");
  app.capture("confirmation-summary");
  expect(store.listResumes()[0]?.plan.state.status).toBe("draft");
  await app.click("确认并更新这份简历");
  expect(store.listResumes()[0]?.plan.state.status).toBe("confirmed");
  expect(store.getFact(fact.id)).toEqual(fact);
  await app.click("返回页面");
  expect(app.frame()).toContain("已确认");
  await app.click("导出 Markdown");
  const layout = workspaceLayout(app.columns, app.rows);
  await app.mouse({ kind: "click", x: layout.content.x + 8, y: app.rows - 5 });
  await app.key("\u0001");
  await app.key(path);
  await app.key("\u0013");
  await app.settled("已完成");
  const current = store.listResumes()[0]!;
  expect(readFileSync(join(path, "通用简历.md"), "utf8")).toBe(renderMarkdown(current));
  expect(store.getFact(fact.id)).toEqual(fact);
});
it.each([
  [120, 36, "dark"],
  [80, 24, "light"],
  [60, 18, "dark"],
  [24, 12, "light"],
] as const)(
  "previews long deterministic Markdown and restores its scroll at %ix%i %s",
  async (columns, rows, theme) => {
    const fact = store.saveManual({
      type: "project",
      name: "中文工具👩‍💻",
      contribution: Array.from({ length: 50 }, (_, i) => `本人编写第 ${i + 1} 个页面`).join("\n"),
    });
    let resume = store.createResume("预览样本");
    resume = store.editResume(resume.id, resume.revision, {
      kind: "add",
      fact,
      part: "contribution",
    });
    const expected = renderMarkdown(resume);
    const app = await screen(columns, rows);
    await app.command("settings");
    await app.click(theme === "light" ? "浅色" : "深色");
    await app.command("resume");
    await app.click("预览样本 ·");
    await app.click("预览正文");
    app.capture("preview", theme);
    await app.click("原文");
    await app.key("\u001b[F");
    app.capture("markdown-end", theme);
    const last = app.frame();
    await app.key("\u001b");
    await app.key("\u001b[H");
    await app.click("预览正文");
    expect(app.frame()).toBe(last);
    expect(renderMarkdown(store.getResume(resume.id)!)).toBe(expected);
    await app.key("\u001b[H");
    await app.click("正文");
    app.capture("preview-return", theme);
  },
);
it.each([
  [120, 36, "dark"],
  [80, 24, "light"],
  [60, 18, "dark"],
  [24, 12, "light"],
] as const)("keeps long final confirmation usable at %ix%i %s", async (columns, rows, theme) => {
  const fact = store.saveManual({
    type: "project",
    name: "中文工具👩‍💻",
    contribution: "本人编写长段落\n".repeat(30),
  });
  let resume = store.createResume("长简历");
  resume = store.editResume(resume.id, resume.revision, {
    kind: "add",
    fact,
    part: "contribution",
  });
  const app = await screen(columns, rows);
  await app.command("settings");
  await app.click(theme === "light" ? "浅色" : "深色");
  await app.command("resume");
  await app.click("长简历 ·");
  await app.click("核对全部最终正文");
  app.capture("long-confirm", theme);
  await app.click("接受建议");
  app.capture("long-summary", theme);
  await app.click("确认并更新这份简历");
  expect(store.getResume(resume.id)?.plan.state.status).toBe("confirmed");
  app.capture("long-confirmed", theme);
});
it("reviews an actual application, discusses without losing choices, applies and undoes", async () => {
  const f = applicationFixture(store);
  const app = await screen();
  await app.command("jobs");
  await app.click("建议岗位");
  await app.command("resume");
  await app.click("岗位简历 ·");
  await app.click("审阅待提交岗位建议");
  await app.click("接受建议");
  expect(store.getResume(f.resume.id)?.application?.panel.progress.s0?.answer?.kind).toBe("change");
  await app.click("返回修改");
  await app.click("讨论");
  await app.key("请解释改写");
  await app.key("\r");
  expect(app.frame()).toContain("未配置模型");
  await app.command("resume");
  expect(app.frame()).toContain("表达建议");
  await app.key("\u0013");
  app.capture("application-summary");
  await app.click("确认并更新这份简历");
  expect(store.getResume(f.resume.id)?.plan.entries[0]?.text).toBe("使用 Vue 完成页面开发");
  expect(store.getFact(f.a.id)).toEqual(f.a);
  await app.click("返回页面");
  await app.click("撤销这份简历的建议应用");
  expect(store.getResume(f.resume.id)?.plan.entries).toEqual(f.resume.plan.entries);
});
it.each([
  [120, 36, "dark"],
  [80, 24, "light"],
  [60, 18, "dark"],
  [24, 12, "light"],
] as const)(
  "keeps resume navigation and frame bounds at %ix%i %s",
  async (columns, rows, theme) => {
    const app = await screen(columns, rows);
    await app.command("settings");
    await app.click(theme === "light" ? "浅色" : "深色");
    await app.command("resume");
    app.capture("list", theme);
    await app.click("新建通用方案");
    app.capture("arrange", theme);
    await app.click("添加条目");
    app.capture("pick", theme);
    await app.key("\u001b");
    await app.command("chat");
    await app.command("resume");
    expect(store.listResumes()).toHaveLength(1);
    app.capture("return", theme);
  },
);

it("sends bounded resume discussion context and keeps candidates unchanged after a model reply", async () => {
  const f = applicationFixture(store);
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "profile-without-contacts",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "unknown",
    },
  });
  const unrelated = store.saveManual({
    type: "project",
    name: "其他岗位材料",
    contribution: "维护其他服务",
  });
  let calls = 0;
  const stream: ProviderStream = async function* (request) {
    calls++;
    expect(request.purpose).toBe("message");
    expect(request.instruction).toContain("岗位简历");
    expect(request.facts.some((fact) => fact.id === unrelated.id)).toBe(false);
    yield {
      type: "result",
      result: { kind: "message", text: "建议保持真实贡献，可以返回面板编辑" },
    };
  };
  const app = await screen(80, 24, stream);
  await app.command("jobs");
  await app.click("建议岗位");
  await app.command("resume");
  await app.click("岗位简历 ·");
  await app.click("审阅待提交岗位建议");
  await app.click("讨论");
  await app.key("请解释简历改写");
  await app.key("\r");
  await app.tick(150);
  expect(calls).toBe(1);
  expect(store.getResume(f.resume.id)?.plan.entries).toEqual(f.resume.plan.entries);
  await app.command("resume");
  expect(app.frame()).toContain("表达建议");
});

it("cancels and retries an export while retaining fields, and isolates completion after navigation", async () => {
  const output = join(path, "cancel-output");
  mkdirSync(output);
  const fact = store.saveManual({ type: "project", name: "项目", contribution: "本人实现界面" });
  let r = store.createResume("取消样本");
  r = store.editResume(r.id, r.revision, { kind: "add", fact, part: "contribution" });
  r = confirmFixture(store, r);
  const app = await screen();
  await app.command("resume");
  await app.click("取消样本 ·");
  await app.click("导出 Markdown");
  await app.key("\u000e");
  await app.key("\u0001");
  await app.key(output);
  let release!: () => void;
  exportGate.current = new Promise<void>((resolve) => {
    release = resolve;
  });
  await app.key("\u0013");
  expect(app.frame()).toContain("正在导出");
  await app.key("\u001b");
  release();
  await app.settled("已取消");
  expect(readdirSync(output)).toEqual([]);
  expect(app.frame().replace(/\n +/g, "")).toContain(output);
  expect(app.frame()).toContain("取消样本.md");
  exportGate.current = new Promise<void>((resolve) => {
    release = resolve;
  });
  await app.key("\u0013");
  await app.key("\t");
  release();
  await app.tick(50);
  expect(app.frame()).toContain("深色");
  await app.command("resume");
  await app.settled("已取消");
  expect(readdirSync(output)).toEqual([]);
  exportGate.current = null;
  await app.key("\u0013");
  await app.settled("已完成");
  expect(readFileSync(join(output, "取消样本.md"), "utf8")).toBe(renderMarkdown(r));
  expect(store.getResume(r.id)).toEqual(r);
});
