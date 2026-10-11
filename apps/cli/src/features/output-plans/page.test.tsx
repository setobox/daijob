import type { ProviderStream } from "../providers/compatible.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
import { applicationFixture } from "./testing.ts";
import { renderMarkdown } from "./markdown.ts";
vi.hoisted(() => {
  vi.stubEnv("FORCE_COLOR", "3");
  vi.stubEnv("NO_COLOR", undefined);
});

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let path: string;
let store: ProfileStore;
beforeEach(() => {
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
async function screen(columns = 80, rows = 24, providerStream?: ProviderStream) {
  let instance: ReturnType<typeof render> | undefined;
  let listener: ((event: MouseEvent) => void) | undefined;
  await act(async () => {
    instance = render(
      <App
        store={store}
        {...(providerStream ? { providerStream } : {})}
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
  return { app, frame, key, tick, mouse, command, click, home, capture, columns, rows };
}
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
