import { expect, test } from "vite-plus/test";
import stringWidth from "string-width";
import { createInputEditor, moveInputCursorTo } from "../src/tui/input-editor.js";
import { layoutInput } from "../src/tui/input-layout.js";

test("word wrapping and caret use the same cells, including spaces and wide glyphs", () => {
  const layout = layoutInput(createInputEditor("abc def你好🙂"), 8, 3);
  expect(layout.lines).toEqual(["abc def", "你好🙂 "]);
  expect(layout.cursor).toEqual({ row: 1, column: 6 });
});

test("reserves a cursor cell at exact boundaries instead of placing it on the border", () => {
  const layout = layoutInput(createInputEditor("你好🙂"), 6, 2);
  expect(layout.lines).toEqual(["你好🙂", " "]);
  expect(layout.cursor).toEqual({ row: 1, column: 0 });
});

test("long multi-line text scrolls to the caret and never exceeds the input area", () => {
  const editor = createInputEditor(`开头\n${"你好🙂".repeat(80)}\n结尾`);
  for (const state of [editor, moveInputCursorTo(editor, "start")]) {
    const layout = layoutInput(state, 13, 3);
    expect(layout.lines.length).toBeLessThanOrEqual(3);
    expect(layout.lines.every((line) => stringWidth(line) <= 13)).toBe(true);
    expect(layout.cursor.row).toBeLessThan(3);
    expect(layout.cursor.column).toBeLessThan(13);
  }
  expect(layoutInput(editor, 13, 3).lines.at(-1)).toBe("结尾 ");
  expect(layoutInput(moveInputCursorTo(editor, "start"), 13, 3).lines[0]).toBe("开头");
});
