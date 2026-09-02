import { expect, test } from "vite-plus/test";
import {
  createInputEditor,
  getCursorLayout,
  inputValue,
  insertInput,
  moveInputCursor,
  removeInputBackward,
  removeInputForward,
  splitGraphemes,
} from "../src/tui/input-editor.js";

test("edits Chinese and joined Emoji by grapheme instead of UTF-16 code units", () => {
  const initial = createInputEditor("你👨‍💻好");

  expect(splitGraphemes("你👨‍💻好")).toEqual(["你", "👨‍💻", "好"]);

  const beforeLastCharacter = moveInputCursor(initial, -1);
  const withoutEmoji = removeInputBackward(beforeLastCharacter);
  const withoutLastCharacter = removeInputForward(withoutEmoji);

  expect(inputValue(withoutEmoji)).toBe("你好");
  expect(withoutEmoji.cursor).toBe(1);
  expect(inputValue(withoutLastCharacter)).toBe("你");
});

test("inserts normalized multiline paste content at the cursor", () => {
  const initial = moveInputCursor(createInputEditor("JD结尾"), -2);
  const result = insertInput(initial, "第一行\r\n第二行");

  expect(inputValue(result)).toBe("JD第一行\n第二行结尾");
  expect(result.cursor).toBe(splitGraphemes("JD第一行\n第二行").length);
});

test("calculates terminal cursor columns for wide text and wrapping", () => {
  expect(getCursorLayout(createInputEditor("你a"), 10, 2)).toEqual({
    column: 5,
    row: 0,
  });
  expect(getCursorLayout(createInputEditor("你你你"), 6, 2)).toEqual({
    column: 2,
    row: 1,
  });
  expect(getCursorLayout(createInputEditor("第一行\n👨‍💻"), 20, 2)).toEqual({
    column: 2,
    row: 1,
  });
});
