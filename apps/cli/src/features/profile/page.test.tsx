import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { stripVTControlCharacters } from "node:util";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import stringWidth from "string-width";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { App } from "../../terminal/app.tsx";
import { ProfileStore } from "@daijob/core";
import { workspaceLayout } from "../../terminal/layout.ts";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { commands } from "../../terminal/commands.ts";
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
async function screen(columns = 80, rows = 24) {
  let instance: ReturnType<typeof render> | undefined;
  let listener: ((event: MouseEvent) => void) | undefined;
  await act(async () => {
    instance = render(
      <App
        store={store}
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
      await mouse({ kind: "wheel", x: layout.content.x, y: layout.content.y, direction: 1 });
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
const paste = (text: string) => `\u001b[200~${text}\u001b[201~`;
it("replaces an underline in the same row and keeps one save status pinned above fields", async () => {
  const app = await screen();
  await app.command("me");
  const initial = app.frame().split("\n");
  const y = initial.findIndex((line) => line.includes("姓名：________"));
  const emailY = initial.findIndex((line) => line.includes("邮箱：________"));
  expect(app.frame()).not.toContain("点击填写");
  await app.mouse({
    kind: "click",
    x: stringWidth(initial[y]!.slice(0, initial[y]!.indexOf("________"))),
    y,
  });
  expect(app.frame().split("\n")[y]).toContain("姓名：________");
  await app.key("小明");
  expect(app.frame().split("\n")[y]).toContain("姓名：小明");
  expect(app.frame().split("\n")[emailY]).toContain("邮箱：________");
  expect(app.frame().match(/保存中/g)).toHaveLength(1);
  expect(app.frame().split("\n")[workspaceLayout(80, 24).content.y]).toContain("资料 · 保存中");
  await app.tick(800);
  expect(app.frame().match(/已保存/g)).toHaveLength(1);
  expect(app.frame().split("\n")[workspaceLayout(80, 24).content.y]).toContain("资料 · 已保存");
  app.capture("inline-field");
});
it("provides one multiline skills input with no grade, assessment or per-skill controls", async () => {
  const originals = [
    store.saveManual({ type: "skill", name: "Vue", selfAssessment: "熟悉" }),
    store.saveManual({
      type: "skill",
      formatVersion: 2,
      name: "TypeScript",
      level: "advanced",
      selfAssessment: "严格类型",
    }),
  ];
  const app = await screen(120, 36);
  await app.command("me");
  expect(app.frame()).toContain("待分级：Vue");
  expect(app.frame()).toContain("深入掌握：TypeScript");
  for (const label of ["技能名称", "能力说明", "熟练度", "新增了解", "删除技能"])
    expect(app.frame()).not.toContain(label);
  await app.click("专业技能");
  await app.key("\u0001");
  await app.key(paste("Vue：熟练"));
  await app.key("\r");
  await app.key("TypeScript：深入掌握");
  expect(app.frame()).toContain("Vue：熟练");
  expect(app.frame()).toContain("TypeScript：深入掌握");
  await app.tick(800);
  const activeSkills = () =>
    store.listFacts().filter((fact) => fact.status === "active" && fact.content.type === "skill");
  expect(activeSkills()).toHaveLength(1);
  expect(activeSkills()[0]?.content).toMatchObject({ name: "Vue：熟练\nTypeScript：深入掌握" });
  app.capture("skills-input");
  await app.key("\u001a");
  expect(originals.map((fact) => store.getFact(fact.id)?.content)).toEqual(
    originals.map((fact) => fact.content),
  );
  expect(activeSkills()).toHaveLength(2);
  await app.key("\u0019");
  expect(activeSkills()).toHaveLength(1);
  await act(async () => cleanup());
  store.close();
  store = new ProfileStore(path);
  const reopened = await screen(120, 36);
  await reopened.command("skill");
  expect(reopened.frame()).toContain("Vue：熟练");
  expect(reopened.frame()).toContain("TypeScript：深入掌握");
});
async function field(app: Awaited<ReturnType<typeof screen>>, name: string, text: string) {
  await app.click(name);
  await app.key("\u0001");
  await app.key(paste(text));
  await app.key("\u001b");
}
it("fills all six sections from an empty database and edits values without a category selector", async () => {
  const app = await screen(120, 36);
  await app.command("me");
  for (const [label, value] of [
    ["姓名", "小明"],
    ["邮箱", "me@example.test"],
    ["手机号", "13800000000"],
    ["所在地", "上海"],
    ["求职意向岗位", "前端开发"],
    ["个人简介", "个人简介"],
  ])
    await field(app, label!, value!);
  await app.click("专业技能");
  await app.key(paste("TypeScript：独立编写严格类型代码\nVue：熟练"));
  await app.key("\u001b");
  await app.click("+ 新增工作经历");
  await app.key("公司");
  await app.key("\u001b");
  await field(app, "所属行业", "软件");
  await field(app, "所属部门", "研发");
  await field(app, "职位名称", "前端开发");
  await field(app, "开始年月", "2023.12");
  await field(app, "结束年月", "2026.04");
  await app.click("实习经历");
  await app.click("1. ________");
  await app.key(paste("开发模块\n优化体验"));
  await app.key("\r");
  await app.key("第二条");
  await app.key("\u001b");
  await app.home();
  await app.click("返回资料");
  await app.click("+ 新增项目经历");
  await app.key("项目");
  await app.key("\u001b");
  await field(app, "担任角色", "核心开发");
  await app.click("至今");
  await app.home();
  await app.click("返回资料");
  await app.click("+ 新增教育经历");
  await app.key("大学");
  await app.key("\u001b");
  await field(app, "学历", "本科");
  await field(app, "专业", "计算机");
  await app.click("全日制");
  await app.home();
  await app.click("返回资料");
  await app.click("+ 新增资格证书");
  await app.key("CET-4");
  await app.key("\u001b");
  await field(app, "取得年月", "2018.12");
  const facts = store.listFacts().filter((fact) => fact.status === "active");
  expect(new Set(facts.map((fact) => fact.content.type)).size).toBe(6);
  expect(facts.find((fact) => fact.content.type === "employment")?.content).toMatchObject({
    employer: "公司",
    period: { start: "2023-12", end: "2026-04" },
    responsibilities: [{ text: "开发模块\n优化体验" }, { text: "第二条" }],
    internship: true,
  });
  expect(app.frame()).not.toContain("资料库");
  expect(app.frame()).not.toContain("选择类型");
  app.capture("six-sections");
}, 20_000);
it("autosaves, preserves chat focus, and applies undo only while the profile owns input", async () => {
  const app = await screen();
  await app.key("聊天草稿");
  await app.command("personal");
  await app.key("姓名");
  expect(app.frame()).toContain("保存中");
  expect(store.listFacts()).toHaveLength(0);
  await app.tick(800);
  expect(app.frame()).toContain("已保存");
  await app.key("\u0001");
  await app.key("新姓名");
  const layout = workspaceLayout(80, 24);
  await app.mouse({ kind: "click", x: layout.editor.x, y: layout.editor.y });
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "新姓名" });
  await app.key("\u001a");
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "新姓名" });
  await app.click("新姓名");
  await app.key("\u001a");
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "姓名" });
  await app.key("\u0019");
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "新姓名" });
  expect(app.frame()).toContain("聊天草稿");
});
it("keeps incomplete drafts through a real store reopen and keeps a fully blank addition out of SQLite", async () => {
  const app = await screen();
  await app.command("employment");
  await app.key("\u001b");
  await field(app, "职位名称", "工程师");
  await field(app, "开始年月", "2023.13");
  expect(store.listFacts()).toEqual([]);
  expect(store.listProfileDrafts()).toHaveLength(1);
  await act(async () => cleanup());
  store.close();
  store = new ProfileStore(path);
  const reopened = await screen();
  await reopened.command("me");
  await reopened.click("未命名工作经历");
  expect(reopened.frame()).toContain("工程师");
  await field(reopened, "公司名称", "公司");
  await field(reopened, "开始年月", "2023.12");
  expect(store.listProfileDrafts()).toEqual([]);
  expect(store.listFacts()).toHaveLength(1);
  await reopened.command("certificate");
  await reopened.key("\u0013");
  expect(store.listProfileDrafts()).toEqual([]);
});
it("preserves edit input on failure, offers retry on exit and then commits before exiting", async () => {
  const app = await screen();
  await app.command("personal");
  await app.key("保留姓名");
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE INSERT ON fact_revisions BEGIN SELECT RAISE(ABORT, 'write failure'); END",
    );
    await app.tick(800);
    expect(app.frame()).toContain("保存失败");
    expect(app.frame().split("\n")[workspaceLayout(80, 24).content.y]).toContain("保存失败 · 重试");
    expect(app.frame()).toContain("保留姓名");
    await app.key("\u0003");
    expect(app.frame()).toContain("仍然退出");
    expect(app.frame()).toContain("重试");
    expect(store.listFacts()).toEqual([]);
    db.exec("DROP TRIGGER fail");
    await app.click("重试");
    expect(store.listFacts()[0]?.content).toMatchObject({ value: "保留姓名" });
  } finally {
    db.close();
  }
});
it("sorts stable records, expands inline, restores detail position and displays duplicate personal conflicts", async () => {
  store.saveManual({ type: "personal", field: "name", value: "旧姓名" });
  store.saveManual({ type: "personal", field: "name", value: "另一个姓名" });
  const ids = [
    store.saveManual({ type: "employment", formatVersion: 2, employer: "未知公司" }).id,
    store.saveManual({
      type: "employment",
      formatVersion: 2,
      employer: "旧公司",
      period: { end: "2022-07" },
    }).id,
    store.saveManual({
      type: "employment",
      formatVersion: 2,
      employer: "新公司",
      period: { start: "2023-12", current: true },
      responsibilities: [{ id: "task", text: "履历内容" }],
    }).id,
  ];
  const app = await screen(120, 36);
  await app.command("me");
  expect(app.frame()).toContain("冲突：2 条");
  await app.click("新公司");
  await app.home();
  await app.click("返回资料");
  expect(app.frame()).toContain("新公司");
  const frame = app.frame();
  expect(frame.indexOf("新公司")).toBeLessThan(frame.indexOf("旧公司"));
  expect(frame.indexOf("旧公司")).toBeLessThan(frame.indexOf("未知公司"));
  await app.click("展开履历");
  expect(app.frame()).toContain("履历内容");
  await app.click("新公司");
  await field(app, "公司名称", "重命名公司");
  expect(store.getFact(ids[2]!)?.content).toMatchObject({ employer: "重命名公司" });
  await app.click("删除整段经历");
  expect(store.getFact(ids[2]!)?.status).toBe("archived");
  await app.key("\u001a");
  expect(store.getFact(ids[2]!)?.status).toBe("active");
});
it("archives, reopens the database and recovers an experience through the secondary entry", async () => {
  const app = await screen(120, 36);
  await app.command("employment");
  await app.key("归档公司");
  await app.key("\u001b");
  await app.click("删除整段经历");
  const id = store.listFacts()[0]!.id;
  expect(store.getFact(id)?.status).toBe("archived");
  await act(async () => cleanup());
  store.close();
  store = new ProfileStore(path);
  const reopened = await screen(120, 36);
  await reopened.command("me");
  await reopened.click("已归档资料");
  await reopened.click("恢复：归档公司");
  expect(store.getFact(id)?.status).toBe("active");
  await reopened.key("\u001a");
  expect(store.getFact(id)?.status).toBe("archived");
});
it("clicks an editor at whole Chinese and emoji glyphs, retaining input during a revision conflict", async () => {
  const fact = store.saveManual({ type: "personal", field: "name", value: "甲👩‍💻乙" });
  const app = await screen();
  await app.command("personal");
  const lines = app.frame().split("\n");
  const y = lines.findIndex((line) => line.includes("甲👩‍💻乙"));
  const x = stringWidth(lines[y]!.slice(0, lines[y]!.indexOf("甲"))) + 2;
  await app.mouse({ kind: "click", x, y });
  await app.key("插");
  await app.tick(800);
  expect(store.getFact(fact.id)?.content).toMatchObject({ value: "甲插👩‍💻乙" });
  const other = new ProfileStore(path);
  try {
    other.saveManual(
      { type: "personal", field: "name", value: "外部姓名" },
      other.getFact(fact.id)!,
    );
    await app.key("本地修改");
    await app.tick(800);
    expect(app.frame()).toContain("保存失败");
    expect(app.frame()).toContain("本地修改");
    expect(store.getFact(fact.id)?.content).toMatchObject({ value: "外部姓名" });
  } finally {
    other.close();
  }
});
it("shows immutable source revisions through the secondary entry", async () => {
  const fact = store.saveManual({ type: "personal", field: "name", value: "旧姓名" });
  const app = await screen(120, 36);
  await app.command("personal");
  await app.key("\u0001");
  await app.key("新姓名");
  await app.key("\u001b");
  await app.click("来源与历史");
  await app.click("姓名");
  expect(app.frame()).toContain("修订 1");
  expect(app.frame()).toContain("旧姓名");
  expect(app.frame()).toContain("用户自述".replace("用户自述", "user-statement"));
  expect(store.getFact(fact.id, 1)?.content).toMatchObject({ value: "旧姓名" });
});
it("numbers multiline items, appends one empty row and supports deletion, undo and redo", async () => {
  const app = await screen();
  await app.command("project");
  await app.key("项目");
  await app.key("\u001b");
  await app.click("1. ________");
  await app.key("第一条");
  await app.key("\n");
  await app.key("当前条目第二行");
  await app.key("\r");
  await app.key("下一条");
  await app.key("\u001b");
  expect(store.listFacts()[0]?.content).toMatchObject({
    descriptions: [{ text: "第一条\n当前条目第二行" }, { text: "下一条" }],
  });
  await app.click("删除第 1 条");
  expect(store.listFacts()[0]?.content).toMatchObject({ descriptions: [{ text: "下一条" }] });
  await app.key("\u001a");
  expect(store.listFacts()[0]?.content).toMatchObject({
    descriptions: [{ text: "第一条\n当前条目第二行" }, { text: "下一条" }],
  });
  await app.key("\u001b[122;6u");
  expect(store.listFacts()[0]?.content).toMatchObject({ descriptions: [{ text: "下一条" }] });
  app.capture("items");
});
it("keeps a long field label, save status and chat ownership visible at minimum size after clearing", async () => {
  store.saveManual({ type: "personal", formatVersion: 2, field: "targetRole", value: "前端" });
  const app = await screen(24, 12);
  await app.command("me");
  await app.click("求职意向岗位");
  await app.key("\u0001");
  await app.key("\u007f");
  await app.tick(800);
  expect(app.frame()).toContain("求职意向岗位");
  expect(app.frame()).toContain("已清空");
  expect(app.frame()).toContain("点此聊天");
  await app.key("新岗位");
  await app.tick(800);
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "新岗位" });
  expect(app.frame()).toContain("已保存");
});
it.each(
  ["dark", "light", "none"].flatMap((theme) =>
    [
      [120, 36],
      [80, 24],
      [60, 18],
      [24, 12],
    ].map(([columns, rows]) => ({ theme, columns: columns!, rows: rows! })),
  ),
)(
  "keeps clicked fields, status, wrapped summaries and chat visible in $theme at $columns × $rows",
  async ({ theme, columns, rows }) => {
    const app = await screen(columns, rows);
    await app.command("settings");
    await app.click(
      ({ dark: "深色", light: "浅色", none: "无彩色" } as const)[
        theme as "dark" | "light" | "none"
      ],
    );
    if (theme === "none") expect(app.app.lastFrame()).not.toContain("[38;");
    await app.command("personal");
    await app.key("姓名👩‍💻");
    app.capture("editing", theme);
    if (theme === "none") expect(app.app.lastFrame()).not.toContain("[38;");
    await app.tick(800);
    expect(app.frame()).toContain("已保存");
    app.capture("saved", theme);
    await app.key("\u001b");
    await app.command("skill");
    await app.key(paste("Vue：熟练\nTypeScript：深入掌握"));
    expect(app.frame()).not.toContain("技能名称");
    expect(app.frame()).not.toContain("能力说明");
    expect(app.frame().match(/保存中/g)).toHaveLength(1);
    app.capture("skills", theme);
    await app.tick(800);
    expect(app.frame().split("\n")[workspaceLayout(columns, rows).content.y]).toContain(
      "资料 · 已保存",
    );
    await app.key("\u001b");
    await app.command("employment");
    await app.key("很长的公司名称用于验证窄屏换行");
    await app.key("\u001b");
    await field(app, "职位名称", "前端开发工程师");
    await app.home();
    await app.click("返回资料");
    await app.click("很长的公司");
    app.capture("detail", theme);
    const layout = workspaceLayout(columns, rows);
    await app.mouse({ kind: "click", x: layout.editor.x, y: layout.editor.y });
    await app.key("聊天");
    expect(app.frame()).toContain("聊天");
    app.capture("chat-focus", theme);
  },
);
