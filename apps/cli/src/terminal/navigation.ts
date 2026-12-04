import { editor, graphemes, type Editor } from "@daijob/core";
import { moveEditorLine } from "./editor.ts";
import type { Region } from "./commands.ts";

export type Navigation<T> = { kind: "handled"; value: T } | { kind: "boundary" };
export type Direction = -1 | 1;
export function adjacentRegion(region: Region, direction: Direction): Region {
  const regions: Region[] = ["list", "detail", "input"];
  return regions[Math.max(0, Math.min(2, regions.indexOf(region) + direction))] ?? region;
}
export function moveLogicalLine(value: Editor, direction: Direction): Navigation<Editor> {
  const chars = graphemes(value.text);
  const hasLine =
    direction < 0
      ? chars.slice(0, value.cursor).includes("\n")
      : chars.slice(value.cursor).includes("\n");
  if (!hasLine) return { kind: "boundary" };
  return {
    kind: "handled",
    value: moveEditorLine(value, direction),
  };
}
export type InputHistory = {
  entries: string[];
  index: number | null;
  draft: Editor;
  edits: Record<number, Editor>;
};
export const emptyHistory = (): InputHistory => ({
  entries: [],
  index: null,
  draft: editor(),
  edits: {},
});
export function recordInput(history: InputHistory, text: string): InputHistory {
  const entries =
    !text.trim() || history.entries.at(-1) === text
      ? history.entries
      : [...history.entries, text].slice(-100);
  return { entries, index: null, draft: editor(), edits: {} };
}
export function navigateInput(
  value: Editor,
  history: InputHistory,
  direction: Direction,
): Navigation<{ editor: Editor; history: InputHistory }> {
  const line = moveLogicalLine(value, direction);
  if (line.kind === "handled") return { kind: "handled", value: { editor: line.value, history } };
  const current = history.index ?? history.entries.length;
  const target = current + direction;
  if (
    target < 0 ||
    target > history.entries.length ||
    (target === history.entries.length && history.index === null)
  )
    return { kind: "boundary" };
  const draft = history.index === null ? value : history.draft;
  const edits =
    history.index === null ? history.edits : { ...history.edits, [history.index]: value };
  if (target === history.entries.length)
    return {
      kind: "handled",
      value: { editor: draft, history: { ...history, draft, edits, index: null } },
    };
  const recalled = edits[target] ?? editor(history.entries[target]);
  const cursor = direction < 0 ? graphemes(recalled.text).length : 0;
  return {
    kind: "handled",
    value: {
      editor: { ...recalled, cursor },
      history: { ...history, draft, edits, index: target },
    },
  };
}
