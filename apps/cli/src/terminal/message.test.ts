import { describe, expect, it } from "vite-plus/test";
import type { Key } from "ink";
import {
  emptyMessage,
  insertMessage,
  messageText,
  messageView,
  editMessage,
  replacePaste,
  removePaste,
  clickMessage,
  emptyMessageHistory,
  recordMessage,
  navigateMessage,
  cursorAt,
} from "./message.ts";
import { editor } from "@daijob/core";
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
const long = "第一行\n第二行\n第三行\n第四行\n第五行\n/quit";
describe("message fragments", () => {
  it("folds only pastes at six logical lines or over 500 glyphs and preserves ordered full text", () => {
    expect(insertMessage(emptyMessage(), "中".repeat(500), true).parts).toHaveLength(500);
    expect(insertMessage(emptyMessage(), "👩‍💻".repeat(501), true).parts).toHaveLength(1);
    const value = insertMessage(
      insertMessage(insertMessage(emptyMessage(), "前"), long, true),
      "后",
    );
    expect(messageView(value).text).toBe("前[Pasted text #1 +6 lines]后");
    expect(messageText(value)).toBe(`前${long}后`);
  });
  it("treats a marker atomically and requires two backspaces before removal", () => {
    const value = insertMessage(emptyMessage(), long, true);
    const selected = editMessage(value, "", key({ backspace: true }));
    expect(messageText(selected)).toBe(long);
    expect(selected.selected).toBe(1);
    expect(messageText(editMessage(selected, "", key({ backspace: true })))).toBe("");
    const two = insertMessage(value, long, true);
    expect(messageView(removePaste(two, 1)).text).toContain("#2");
    expect(messageText(replacePaste(value, 1, "更正全文"))).toBe("更正全文");
  });
  it("clicks Unicode glyph boundaries and opens whole folded text", () => {
    const value = insertMessage(emptyMessage(), "中👩‍💻é");
    expect(cursorAt(editor("中👩‍💻é"), 30, 4, 0)).toBe(2);
    expect(clickMessage(value, 30, 2, 0).draft.cursor).toBe(1);
    const pasted = insertMessage(value, long, true);
    expect(clickMessage(pasted, 60, 10, 0).paste?.text).toBe(long);
  });
  it("restores original blocks, cursor and edits after history navigation without sending", () => {
    const draft = insertMessage(emptyMessage(), long, true);
    const history = recordMessage(emptyMessageHistory(), "已发送");
    const recalled = navigateMessage(draft, history, -1)!;
    expect(messageText(recalled.draft)).toBe("已发送");
    const restored = navigateMessage(recalled.draft, recalled.history, 1)!;
    expect(restored.draft).toEqual(draft);
    expect(messageView(restored.draft).text).toContain("Pasted text");
  });
  it("deduplicates adjacent submitted history and bounds it at 100", () => {
    let history = emptyMessageHistory();
    for (let i = 0; i < 102; i++) history = recordMessage(history, `${i}`);
    history = recordMessage(recordMessage(history, "101"), "   ");
    expect(history.entries).toHaveLength(100);
    expect(history.entries[0]).toBe("2");
  });
  it("sends all 158 JD lines in order after editing and never retains executable controls", () => {
    const jd = Array.from({ length: 158 }, (_, i) => `JD${i + 1} 中文👩‍💻 /quit`).join("\n");
    const value = insertMessage(insertMessage(emptyMessage(), "前言\n"), jd + "\u0003\u0013", true);
    expect(messageView(value).text).toBe("前言\n[Pasted text #1 +158 lines]");
    const revised = replacePaste(value, 1, `${jd}（已核对）`);
    const sent = messageText(insertMessage(revised, "\n结尾"));
    expect(sent).toBe(`前言\n${jd}（已核对）\n结尾`);
    expect(recordMessage(emptyMessageHistory(), sent).entries).toEqual([sent]);
  });
});
