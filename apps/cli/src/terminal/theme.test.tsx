import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import { beforeEach, afterEach, expect, it, vi } from "vite-plus/test";
import { App } from "./app.tsx";
import { ProfileStore } from "../features/profile/store.ts";
import { palette, type Theme } from "./surface.tsx";
import type { MouseEvent } from "./mouse.ts";
import stringWidth from "string-width";
import { workspaceLayout } from "./layout.ts";

vi.hoisted(() => {
  vi.stubEnv("FORCE_COLOR", "3");
  vi.stubEnv("NO_COLOR", undefined);
});
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let directory: string;
let store: ProfileStore;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("COLORTERM", "truecolor");
  vi.stubEnv("NO_COLOR", undefined);
  directory = mkdtempSync(join(tmpdir(), "daijob-theme-"));
  store = new ProfileStore(directory);
});
afterEach(async () => {
  await act(async () => cleanup());
  store.close();
  rmSync(directory, { recursive: true, force: true });
  vi.useRealTimers();
});

const themes = [
  ["dark", 1],
  ["light", 2],
  ["none", 3],
] as const;
const sizes = [
  [120, 36],
  [80, 24],
  [60, 18],
  [24, 12],
] as const;
it.each(
  themes.flatMap(([theme, index]) =>
    sizes.map(([columns, rows]) => ({ theme, index, columns, rows })),
  ),
)(
  "keeps profile and panel errors readable in $theme mode at $columns x $rows",
  async ({ theme, index, columns, rows }) => {
    let app: ReturnType<typeof render>;
    let mouse: ((event: MouseEvent) => void) | undefined;
    await act(async () => {
      app = render(
        <App
          store={store}
          mouse={{
            subscribe(handler) {
              mouse = handler;
              return () => {
                mouse = undefined;
              };
            },
          }}
        />,
      );
    });
    async function key(text: string) {
      await act(async () => {
        app.stdin.write(text);
        await vi.advanceTimersByTimeAsync(30);
      });
    }
    // Prove this test exercises ANSI colors, even when CI itself has a plain output stream.
    expect(app!.lastFrame()).toContain("\u001b[38;2;153;153;153m");
    await act(async () => {
      Object.defineProperty(app.stdout, "columns", { configurable: true, value: columns });
      Object.defineProperty(app.stdout, "rows", { configurable: true, value: rows });
      app.stdout.emit("resize");
      await vi.advanceTimersByTimeAsync(10);
    });
    await key("/settings");
    await key("\r");
    const label = ["跟随终端", "深色", "浅色", "无彩色"][index]!;
    for (
      let i = 0;
      i < 12 && !stripVTControlCharacters(app!.lastFrame() ?? "").includes(`› ${label}`);
      i++
    )
      await key("\u001b[B");
    expect(stripVTControlCharacters(app!.lastFrame() ?? "")).toContain(`› ${label}`);
    await key("\r");
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("appearance-settings");
    await key("\u001b");
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("appearance-home");
    await key("/model");
    await key("\r");
    await key("\u0013");
    expect(app!.stderr.frames).toEqual([]);
    expect(stripVTControlCharacters(app!.lastFrame() ?? "")).toContain("Endpoint 需为");
    assertColor(app!.lastFrame() ?? "", theme);
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("model-error");
    await key("\u001b[B");
    await key("\u001b[B");
    await key("DAIJOB_TEST_KEY");
    expect(stripVTControlCharacters(app!.lastFrame() ?? "")).not.toContain("DAIJOB_TEST_KEY");
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("model-credential");
    await key("\u001b");
    await key("\u001b");
    await key("/me");
    await key("\r");
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("appearance-profile");
    await key("\u001b");
    await key("/skill");
    await key("\r");
    await key("\u0013");
    expect(app!.lastFrame()).toContain("请填写有效的技能名称");
    assertColor(app!.lastFrame() ?? "", theme);
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("profile-error");
    const prior = app!.lastFrame();
    const formLines = stripVTControlCharacters(prior ?? "").split("\n");
    const saveY = formLines.findIndex((line) => line.includes("保存修改"));
    await act(async () => {
      mouse?.({
        kind: "move",
        x: stringWidth(formLines[saveY]!.split("保存修改")[0] ?? ""),
        y: saveY,
      });
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(app!.lastFrame()).not.toBe(prior);
    expect(stripVTControlCharacters(app!.lastFrame() ?? "")).toBe(
      stripVTControlCharacters(prior ?? ""),
    );
    assertColor(app!.lastFrame() ?? "", theme);
    if (theme !== "none") {
      expect(app!.lastFrame()).toContain("\u001b[38;2;255;255;255m");
      expect(app!.lastFrame()).toContain("\u001b[48;2;55;55;55m");
    }
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    capture("profile-hover");
    await act(async () => {
      mouse?.({ kind: "move", x: columns - 1, y: rows - 1 });
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(app!.lastFrame()).toBe(prior);
    await key("\u001b");
    await key("\u001b");
    await key("/demo-panel");
    await key("\r");
    const options = stripVTControlCharacters(app!.lastFrame() ?? "").split("\n");
    const optionY = options.findIndex((line) => line.includes("○"));
    await act(async () => {
      mouse?.({ kind: "move", x: 3, y: optionY });
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(app!.lastFrame()).not.toContain("✓ 项目选择与排序");
    expect(store.listFacts()).toHaveLength(0);
    capture("panel-hover");
    assertContentStyle(app!.lastFrame() ?? "", theme, columns, rows);
    await key("\u0013");
    const lines = stripVTControlCharacters(app!.lastFrame() ?? "").split("\n");
    const y = lines.findIndex((line) => line.includes("确认模拟"));
    expect(y).toBeGreaterThanOrEqual(0);
    const line = lines[y]!;
    await act(async () => {
      mouse?.({ kind: "click", x: stringWidth(line.slice(0, line.indexOf("确认模拟"))), y });
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(app!.lastFrame()).toContain("仍有待回答");
    assertColor(app!.lastFrame() ?? "", theme);
    capture("panel-error");
    function capture(state: string) {
      const frame = app.lastFrame() ?? "";
      expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
      expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
        columns,
      );
      if (process.env.DAIJOB_CAPTURE_DIR) {
        mkdirSync(process.env.DAIJOB_CAPTURE_DIR, { recursive: true });
        writeFileSync(
          join(process.env.DAIJOB_CAPTURE_DIR, `${state}-${theme}-${columns}x${rows}.json`),
          JSON.stringify({ columns, rows, theme, frame }, null, 2),
        );
      }
    }
  },
);

function assertColor(frame: string, theme: Theme) {
  const foreground = new RegExp(`${String.fromCharCode(27)}\\[(?:3[0-8]|9[0-7])(?:;[0-9]+)*m`);
  if (theme === "none") expect(frame).not.toMatch(foreground);
  else expect(frame).toContain("\u001b[38;2;153;153;153m");
}

function assertContentStyle(frame: string, theme: Theme, columns: number, rows: number) {
  const content = frame.split("\n").slice(workspaceLayout(columns, rows).content.y).join("\n");
  expect(content).not.toContain("\u001b[4m");
  const colors = [
    ...content.matchAll(new RegExp(`${String.fromCharCode(27)}\\[38;2;(\\d+;\\d+;\\d+)m`, "g")),
  ].map((match) => match[1]);
  if (theme === "none") expect(colors).toEqual([]);
  else {
    expect(colors.length).toBeGreaterThan(0);
    expect(colors.every((color) => color === "153;153;153" || color === "255;255;255")).toBe(true);
  }
}

it("respects NO_COLOR, automatic light backgrounds and basic-color terminals", () => {
  vi.stubEnv("COLORFGBG", "0;15");
  expect(palette("auto")).toEqual(palette("light"));
  expect(palette("light")).not.toEqual(palette("dark"));
  vi.stubEnv("COLORTERM", undefined);
  vi.stubEnv("WT_SESSION", undefined);
  expect(palette("dark")).toMatchObject({ blue: "blue", cyan: "cyan" });
  vi.stubEnv("NO_COLOR", "1");
  expect(palette("light")).toEqual(palette("none"));
});
