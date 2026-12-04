import { describe, expect, it } from "vite-plus/test";
import type { Key } from "ink";
import stringWidth from "string-width";
import { editor } from "@daijob/core";
import { editKey, editorView, insertText, layoutText, selectedText } from "./editor.ts";

const key = (parts: Partial<Key>): Key => ({
  upArrow: false,
  downArrow: false,
  leftArrow: false,
  rightArrow: false,
  pageDown: false,
  pageUp: false,
  home: false,
  end: false,
  return: false,
  escape: false,
  ctrl: false,
  shift: false,
  tab: false,
  backspace: false,
  delete: false,
  meta: false,
  super: false,
  hyper: false,
  capsLock: false,
  numLock: false,
  ...parts,
});
describe("multiline Unicode editing", () => {
  it("selects complete graphemes, replaces the selection and deletes words", () => {
    const all = editKey(editor("中文👩‍💻é\nalpha beta"), "a", key({ ctrl: true }));
    expect(selectedText(all)).toBe(all.text);
    expect(insertText(all, "新")).toEqual(editor("新"));
    expect(editKey(all, "", key({ backspace: true }))).toEqual(editor());
    const one = editKey(editor("中👩‍💻"), "", key({ leftArrow: true, shift: true }));
    expect(selectedText(one)).toBe("👩‍💻");
    expect(editKey(editor("alpha beta  "), "", key({ backspace: true, ctrl: true })).text).toBe(
      "alpha ",
    );
    expect(editKey(editor("工程师 求职"), "w", key({ ctrl: true })).text).toBe("工程师 ");
  });
  it("keeps Home and vertical movement valid around an initial empty line", () => {
    expect(editKey({ text: "\nabc", cursor: 0 }, "", key({ home: true })).cursor).toBe(0);
    expect(editKey({ text: "\nabc", cursor: 2 }, "", key({ upArrow: true })).cursor).toBe(0);
    expect(editKey({ text: "\nabc", cursor: 0 }, "u", key({ ctrl: true }))).toEqual({
      text: "\nabc",
      cursor: 0,
    });
  });
  it("keeps the cursor before a full-width newline within the terminal", () => {
    const view = editorView({ text: "中文\n下一行", cursor: 2 }, 4, 3);
    expect(view.cursor.x).toBeLessThan(4);
  });
  it("inserts Chinese and edits emoji/combining marks by grapheme", () => {
    let state = insertText(editor("中文"), "👩‍💻e\u0301");
    expect(state.cursor).toBe(4);
    state = editKey(state, "", key({ backspace: true }));
    expect(state.text).toBe("中文👩‍💻");
    state = editKey(state, "", key({ leftArrow: true }));
    state = editKey(state, "", key({ delete: true }));
    expect(state.text).toBe("中文");
    expect(insertText(editor("e"), "\u0301").cursor).toBe(1);
  });
  it("keeps multiline paste as text, normalizes CRLF and removes terminal controls", () => {
    const text = "职位\r\n".repeat(1000) + "/quit\r\n\u0003";
    const state = insertText(editor(), text);
    expect(state.text).toBe("职位\n".repeat(1000) + "/quit\n");
    expect(editKey(state, "", key({ return: true })).text).toBe(state.text + "\n");
  });
  it("moves by logical lines and supports line deletion shortcuts", () => {
    let state = editor("中文ab\nxy");
    state = editKey(state, "", key({ upArrow: true }));
    expect(state.cursor).toBe(1);
    state = editKey(state, "e", key({ ctrl: true }));
    expect(state.cursor).toBe(4);
    state = editKey(state, "u", key({ ctrl: true }));
    expect(state.text).toBe("\nxy");
    expect(editKey({ text: "a\nbc", cursor: 2 }, "k", key({ ctrl: true })).text).toBe("a\n");
  });
  it("wraps Chinese/emoji on display columns and keeps cursor in the viewport", () => {
    const state = editor("中文👩‍💻ab\n后续内容");
    const layout = layoutText(state.text, 4);
    expect(layout.lines.every((line) => stringWidth(line) <= 4)).toBe(true);
    expect(layout.positions[2]).toEqual({ x: 0, y: 1 });
    const view = editorView(state, 4, 2);
    expect(view.lines).toHaveLength(2);
    expect(view.cursor.y).toBe(1);
    expect(view.cursor.x).toBeLessThan(4);
  });
});
