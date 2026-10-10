import type { Key } from "ink";
import {
  editKey,
  graphemes,
  plainText,
  layoutText,
  selectionRange,
  type Editor,
} from "./editor.ts";
import { moveLogicalLine } from "./navigation.ts";

export type PasteEdit = { value: Editor; top: number | undefined };
type Part =
  | { kind: "text"; text: string }
  | { kind: "paste"; id: number; text: string; editing?: PasteEdit };
export type MessageDraft = {
  parts: Part[];
  cursor: number;
  nextId: number;
  selected: number | null;
  anchor?: number;
};
export const emptyMessage = (): MessageDraft => ({
  parts: [],
  cursor: 0,
  nextId: 1,
  selected: null,
});
export const messageText = (draft: MessageDraft) => draft.parts.map((part) => part.text).join("");
export const pasteLabel = (part: Extract<Part, { kind: "paste" }>) =>
  `[Pasted text #${part.id} +${part.text.split("\n").length} lines]`;
const partText = (part: Part) => (part.kind === "paste" ? pasteLabel(part) : part.text);
export function messageView(draft: MessageDraft) {
  const text = draft.parts.map(partText).join("");
  const cursor = graphemes(draft.parts.slice(0, draft.cursor).map(partText).join("")).length;
  return {
    text,
    cursor,
    ...(draft.anchor === undefined
      ? {}
      : { anchor: graphemes(draft.parts.slice(0, draft.anchor).map(partText).join("")).length }),
  };
}
export const selectedMessageText = (draft: MessageDraft) => {
  const [start, end] = selectionRange(draft);
  return draft.parts
    .slice(start, end)
    .map((part) => part.text)
    .join("");
};
export function insertMessage(draft: MessageDraft, text: string, paste = false): MessageDraft {
  const [start, end] = selectionRange(draft);
  if (start !== end)
    draft = {
      ...draft,
      parts: [...draft.parts.slice(0, start), ...draft.parts.slice(end)],
      cursor: start,
    };
  const clean = plainText(text);
  const folded = paste && (clean.split("\n").length >= 6 || graphemes(clean).length > 500);
  const additions: Part[] = folded
    ? [{ kind: "paste", id: draft.nextId, text: clean }]
    : graphemes(clean).map((text) => ({ kind: "text", text }));
  // Merge adjacent text runs so a combining mark inserted after a letter remains one glyph.
  const before = [...draft.parts.slice(0, draft.cursor), ...additions];
  const normalize = (parts: Part[]) => {
    const result: Part[] = [];
    let run = "";
    const flush = () => {
      result.push(...graphemes(run).map((text): Part => ({ kind: "text", text })));
      run = "";
    };
    for (const part of parts) {
      if (part.kind === "text") run += part.text;
      else {
        flush();
        result.push(part);
      }
    }
    flush();
    return result;
  };
  return {
    parts: normalize([...before, ...draft.parts.slice(draft.cursor)]),
    cursor: normalize(before).length,
    nextId: draft.nextId + Number(folded),
    selected: null,
  };
}
export function fromMessageText(text: string) {
  return insertMessage(emptyMessage(), text, true);
}
function cursorFromDisplay(draft: MessageDraft, displayCursor: number) {
  let offset = 0;
  for (const [i, part] of draft.parts.entries()) {
    const end = offset + graphemes(partText(part)).length;
    if (displayCursor < end) return i;
    offset = end;
  }
  return draft.parts.length;
}
export function editMessage(draft: MessageDraft, text: string, key: Key): MessageDraft {
  const [start, end] = selectionRange(draft);
  const deleting = key.backspace || key.delete || (key.ctrl && ["w", "u", "k"].includes(text));
  if (deleting && start !== end) return insertMessage(draft, "");
  const index = key.backspace ? draft.cursor - 1 : draft.cursor;
  const target = draft.parts[index];
  if (
    (key.backspace || key.delete) &&
    !key.ctrl &&
    !key.meta &&
    target?.kind === "paste" &&
    draft.selected !== target.id
  )
    return { ...draft, selected: target.id };
  const virtual: Editor = {
    text: draft.parts.map((part) => (part.kind === "paste" ? "\ufffc" : part.text)).join(""),
    cursor: draft.cursor,
    ...(draft.anchor === undefined ? {} : { anchor: draft.anchor }),
  };
  if (
    key.leftArrow ||
    key.rightArrow ||
    key.home ||
    key.end ||
    key.upArrow ||
    key.downArrow ||
    (key.ctrl && ["a", "e"].includes(text))
  ) {
    const next = editKey(virtual, text, key);
    const { anchor: _anchor, ...rest } = draft;
    return {
      ...rest,
      cursor: next.cursor,
      ...(next.anchor === undefined ? {} : { anchor: next.anchor }),
      selected: null,
    };
  }
  if (deleting) {
    const next = editKey(virtual, text, key);
    const removed = draft.parts.length - graphemes(next.text).length;
    const from = Math.min(draft.cursor, next.cursor);
    const { anchor: _anchor, ...rest } = draft;
    return {
      ...rest,
      parts: [...draft.parts.slice(0, from), ...draft.parts.slice(from + removed)],
      cursor: next.cursor,
      selected: null,
    };
  }
  if (key.return || (key.ctrl && text === "j")) return insertMessage(draft, "\n");
  if (!key.ctrl && !key.meta && !key.escape && !key.tab) return insertMessage(draft, text);
  return draft;
}
export function replacePaste(draft: MessageDraft, id: number, text: string): MessageDraft {
  return {
    ...draft,
    parts: draft.parts.map((part) =>
      part.kind === "paste" && part.id === id ? { kind: "paste", id, text: plainText(text) } : part,
    ),
  };
}
export function editPaste(draft: MessageDraft, id: number, editing: PasteEdit): MessageDraft {
  return {
    ...draft,
    parts: draft.parts.map((part) =>
      part.kind === "paste" && part.id === id ? { ...part, editing } : part,
    ),
  };
}
export function removePaste(draft: MessageDraft, id: number): MessageDraft {
  const index = draft.parts.findIndex((part) => part.kind === "paste" && part.id === id);
  if (index < 0) return draft;
  return {
    ...draft,
    parts: draft.parts.filter((_, i) => i !== index),
    cursor: draft.cursor - Number(index < draft.cursor),
    selected: null,
  };
}
export function adjacentPaste(draft: MessageDraft) {
  const selected = draft.parts.find((part) => part.kind === "paste" && part.id === draft.selected);
  const part =
    selected ??
    [draft.parts[draft.cursor], draft.parts[draft.cursor - 1]].find(
      (part) => part?.kind === "paste",
    );
  return part?.kind === "paste" ? part : undefined;
}
export function cursorAt(value: Editor, columns: number, x: number, y: number): number {
  const positions = layoutText(value.text, columns - 1).positions;
  let best = value.cursor;
  let distance = Infinity;
  for (const [i, position] of positions.entries()) {
    const nextDistance = Math.abs(position.y - y) * columns * 2 + Math.abs(position.x - x);
    if (nextDistance < distance) {
      best = i;
      distance = nextDistance;
    }
  }
  return best;
}
export function clickMessage(draft: MessageDraft, columns: number, x: number, y: number) {
  const displayCursor = cursorAt(messageView(draft), columns, x, y);
  const cursor = cursorFromDisplay(draft, displayCursor);
  const part = draft.parts[cursor];
  return {
    draft: { ...draft, cursor, anchor: cursor, selected: part?.kind === "paste" ? part.id : null },
    paste: part?.kind === "paste" ? part : undefined,
  };
}
export type MessageHistory = {
  entries: string[];
  index: number | null;
  draft: MessageDraft;
  edits: Record<number, MessageDraft>;
};
export const emptyMessageHistory = (): MessageHistory => ({
  entries: [],
  index: null,
  draft: emptyMessage(),
  edits: {},
});
export function recordMessage(history: MessageHistory, text: string): MessageHistory {
  return {
    ...emptyMessageHistory(),
    entries:
      !text.trim() || history.entries.at(-1) === text
        ? history.entries
        : [...history.entries, text].slice(-100),
  };
}
export function navigateMessage(draft: MessageDraft, history: MessageHistory, direction: -1 | 1) {
  const line = moveLogicalLine(messageView(draft), direction);
  if (line.kind === "handled")
    return {
      draft: { ...draft, cursor: cursorFromDisplay(draft, line.value.cursor), selected: null },
      history,
    };
  const target = (history.index ?? history.entries.length) + direction;
  if (
    target < 0 ||
    target > history.entries.length ||
    (target === history.entries.length && history.index === null)
  )
    return null;
  const original = history.index === null ? draft : history.draft;
  const edits =
    history.index === null ? history.edits : { ...history.edits, [history.index]: draft };
  const recalled = edits[target] ?? fromMessageText(history.entries[target] ?? "");
  return {
    draft:
      target === history.entries.length
        ? original
        : { ...recalled, cursor: direction < 0 ? recalled.parts.length : 0 },
    history: {
      ...history,
      index: target === history.entries.length ? null : target,
      edits,
      draft: original,
    },
  };
}
