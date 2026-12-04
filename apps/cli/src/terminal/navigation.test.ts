import { describe, expect, it } from "vite-plus/test";
import { editor } from "@daijob/core";
import {
  adjacentRegion,
  emptyHistory,
  moveLogicalLine,
  navigateInput,
  recordInput,
  type InputHistory,
} from "./navigation.ts";

describe("region and input navigation", () => {
  it("stops at the outer region boundaries", () => {
    expect(adjacentRegion("list", -1)).toBe("list");
    expect(adjacentRegion("list", 1)).toBe("detail");
    expect(adjacentRegion("detail", 1)).toBe("input");
    expect(adjacentRegion("input", -1)).toBe("detail");
    expect(adjacentRegion("input", 1)).toBe("input");
  });
  it("prioritizes logical lines, including empty lines, over history", () => {
    const history = recordInput(emptyHistory(), "历史");
    const moved = navigateInput(editor("中文\n\n末行"), history, -1);
    expect(moved).toMatchObject({
      kind: "handled",
      value: { editor: { cursor: 3, text: "中文\n\n末行" }, history: { index: null } },
    });
    expect(moveLogicalLine({ text: "\nabc", cursor: 0 }, -1)).toEqual({ kind: "boundary" });
    expect(moveLogicalLine(editor("x".repeat(200)), -1)).toEqual({ kind: "boundary" });
  });
  it("restores the exact draft and keeps edited history separate from submitted records", () => {
    let history = recordInput(recordInput(emptyHistory(), "旧一\n旧二"), "较新");
    const draft = { text: "未提交", cursor: 1 };
    const older = navigateInput(draft, history, -1);
    if (older.kind !== "handled") throw new Error("expected history");
    history = older.value.history;
    const oldest = navigateInput(editor("临时编辑"), history, -1);
    if (oldest.kind !== "handled") throw new Error("expected older history");
    expect(oldest.value.editor).toEqual(editor("旧一\n旧二"));
    expect(oldest.value.history.entries).toEqual(["旧一\n旧二", "较新"]);
    const newer = navigateInput(oldest.value.editor, oldest.value.history, 1);
    if (newer.kind !== "handled") throw new Error("expected newer history");
    expect(newer.value.editor).toEqual({ text: "临时编辑", cursor: 0 });
    const restored = navigateInput(newer.value.editor, newer.value.history, 1);
    expect(restored).toMatchObject({
      kind: "handled",
      value: { editor: draft, history: { index: null } },
    });
  });
  it("exits history only after the oldest entry's first logical line", () => {
    const history: InputHistory = { ...recordInput(emptyHistory(), "a\nb"), index: 0 };
    const line = navigateInput(editor("a\nb"), history, -1);
    expect(line).toMatchObject({ kind: "handled", value: { editor: { cursor: 1 } } });
    if (line.kind !== "handled") throw new Error("expected line");
    expect(navigateInput(line.value.editor, line.value.history, -1)).toEqual({ kind: "boundary" });
    expect(navigateInput(editor(), emptyHistory(), -1)).toEqual({ kind: "boundary" });
  });
  it("deduplicates consecutive submissions, keeps 100 entries and resets browsing on submit", () => {
    let history = emptyHistory();
    for (let i = 0; i < 102; i++) history = recordInput(history, `text-${i}`);
    expect(history.entries).toHaveLength(100);
    expect(history.entries[0]).toBe("text-2");
    expect(recordInput(history, "text-101").entries).toEqual(history.entries);
    expect(recordInput(history, " \n").entries).toEqual(history.entries);
    expect(
      recordInput({ ...history, index: 0, edits: { 0: editor("edited") } }, "edited"),
    ).toMatchObject({ index: null, edits: {} });
    expect(emptyHistory().entries).toEqual([]);
  });
});
