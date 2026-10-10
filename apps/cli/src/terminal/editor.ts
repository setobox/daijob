import stringWidth from "string-width";
import type { Key } from "ink";

const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
export const graphemes = (text: string): string[] =>
  Array.from(segmenter.segment(text), (part) => part.segment);
export type Editor = { text: string; cursor: number; anchor?: number };
export const editor = (text = ""): Editor => ({ text, cursor: graphemes(text).length });
export const selectionRange = (state: Pick<Editor, "cursor" | "anchor">) =>
  [
    Math.min(state.cursor, state.anchor ?? state.cursor),
    Math.max(state.cursor, state.anchor ?? state.cursor),
  ] as const;
export function selectedText(state: Editor) {
  const [start, end] = selectionRange(state);
  return graphemes(state.text).slice(start, end).join("");
}
const words = new Intl.Segmenter("zh", { granularity: "word" });
export function wordBoundary(text: string, cursor: number, direction: -1 | 1): number {
  const chars = graphemes(text);
  const before = chars.slice(0, cursor).join("").length;
  const segments = Array.from(words.segment(text)).filter((part) => part.segment.trim());
  const target =
    direction < 0
      ? (segments.findLast((part) => part.index < before)?.index ?? 0)
      : (() => {
          const part = segments.find((part) => part.index + part.segment.length > before);
          return part ? part.index + part.segment.length : text.length;
        })();
  return graphemes(text.slice(0, target)).length;
}

/** Remove terminal control characters, preserving line breaks and readable tabs. */
export function plainText(text: string): string {
  return (
    text
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, "  ")
      // Terminal controls are intentionally stripped at the input/display boundary.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, "")
  );
}

export function insertText(state: Editor, input: string): Editor {
  const value = plainText(input);
  const chars = graphemes(state.text);
  const [start, end] = selectionRange(state);
  const prefix = chars.slice(0, start).join("") + value;
  return { text: prefix + chars.slice(end).join(""), cursor: graphemes(prefix).length };
}

export function moveEditorLine(state: Editor, direction: -1 | 1): Editor {
  const chars = graphemes(state.text);
  const start = chars.slice(0, state.cursor).lastIndexOf("\n") + 1;
  const nextBreak = chars.indexOf("\n", state.cursor);
  const end = nextBreak === -1 ? chars.length : nextBreak;
  const column = stringWidth(chars.slice(start, state.cursor).join(""));
  const targetStart =
    direction < 0
      ? start === 0
        ? 0
        : chars.slice(0, start - 1).lastIndexOf("\n") + 1
      : Math.min(chars.length, end + 1);
  const targetEndIndex = chars.indexOf("\n", targetStart);
  const targetEnd = targetEndIndex === -1 ? chars.length : targetEndIndex;
  let cursor = targetStart;
  let width = 0;
  while (cursor < targetEnd && width + stringWidth(chars[cursor] ?? "") <= column) {
    width += stringWidth(chars[cursor] ?? "");
    cursor++;
  }
  return { ...state, cursor };
}

/** Logical line movement; wrapped visual rows are only a presentation concern. */
export function editKey(state: Editor, input: string, key: Key): Editor {
  const chars = graphemes(state.text);
  const start = chars.slice(0, state.cursor).lastIndexOf("\n") + 1;
  const nextBreak = chars.indexOf("\n", state.cursor);
  const end = nextBreak === -1 ? chars.length : nextBreak;
  const [selectionStart, selectionEnd] = selectionRange(state);
  const hasSelection = selectionStart !== selectionEnd;
  const move = (cursor: number): Editor => ({
    text: state.text,
    cursor,
    ...(key.shift ? { anchor: state.anchor ?? state.cursor } : {}),
  });
  if (key.ctrl && input === "a") return { text: state.text, anchor: 0, cursor: chars.length };
  if (key.leftArrow || key.rightArrow) {
    const direction = key.leftArrow ? -1 : 1;
    return move(
      key.ctrl || key.meta
        ? wordBoundary(state.text, state.cursor, direction)
        : hasSelection && !key.shift
          ? direction < 0
            ? selectionStart
            : selectionEnd
          : Math.max(0, Math.min(chars.length, state.cursor + direction)),
    );
  }
  if (key.home) return move(key.ctrl ? 0 : start);
  if (key.end || (key.ctrl && input === "e")) return move(key.ctrl && key.end ? chars.length : end);
  if (key.upArrow || key.downArrow) return move(moveEditorLine(state, key.upArrow ? -1 : 1).cursor);
  if ((key.backspace || key.delete || (key.ctrl && input === "w")) && hasSelection)
    return insertText(state, "");
  if ((key.backspace && (key.ctrl || key.meta)) || (key.ctrl && input === "w")) {
    const from = wordBoundary(state.text, state.cursor, -1);
    chars.splice(from, state.cursor - from);
    return { text: chars.join(""), cursor: from };
  }
  if (key.delete && (key.ctrl || key.meta)) {
    chars.splice(state.cursor, wordBoundary(state.text, state.cursor, 1) - state.cursor);
    return { text: chars.join(""), cursor: state.cursor };
  }
  if (key.backspace && state.cursor > 0) {
    chars.splice(state.cursor - 1, 1);
    return { text: chars.join(""), cursor: state.cursor - 1 };
  }
  if (key.delete) {
    chars.splice(state.cursor, 1);
    return { ...state, text: chars.join("") };
  }
  if (key.ctrl && input === "u") {
    chars.splice(start, state.cursor - start);
    return { text: chars.join(""), cursor: start };
  }
  if (key.ctrl && input === "k") {
    chars.splice(state.cursor, end - state.cursor);
    return { ...state, text: chars.join("") };
  }
  if (key.return) return insertText(state, "\n");
  if (!key.ctrl && !key.meta && !key.escape && !key.tab && !key.backspace)
    return insertText(state, input);
  return state;
}

export function layoutText(
  text: string,
  columns: number,
): { lines: string[]; positions: { x: number; y: number }[] } {
  const width = Math.max(2, columns);
  const lines = [""];
  const positions: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  for (const char of graphemes(text)) {
    const size = stringWidth(char);
    if (char !== "\n" && x + size > width) {
      x = 0;
      y++;
      lines.push("");
    }
    positions.push({ x, y });
    if (char === "\n") {
      x = 0;
      y++;
      lines.push("");
    } else {
      lines[y] += char;
      x += size;
    }
  }
  if (x >= width) {
    x = 0;
    y++;
    lines.push("");
  }
  positions.push({ x, y });
  return { lines, positions };
}

export function editorView(state: Editor, columns: number, rows: number, requestedTop?: number) {
  // Reserve a cell so the cursor before a newline never lands beyond the viewport.
  const layout = layoutText(state.text, columns - 1);
  const cursor = layout.positions[state.cursor] ?? { x: 0, y: 0 };
  const maxTop = Math.max(0, layout.lines.length - rows);
  const top =
    requestedTop === undefined
      ? Math.max(0, cursor.y - Math.max(1, rows) + 1)
      : Math.max(0, Math.min(maxTop, requestedTop));
  const [start, end] = selectionRange(state);
  const selected = new Set(
    layout.positions
      .slice(start, end)
      .filter((point) => point.y >= top && point.y < top + rows)
      .map((point) => `${point.x}/${point.y}`),
  );
  return {
    lines: layout.lines.slice(top, top + rows),
    selection: layout.lines.slice(top, top + rows).map((line, row) => {
      let column = 0;
      const spans: { text: string; selected: boolean }[] = [];
      for (const text of graphemes(line)) {
        const active = selected.has(`${column}/${top + row}`);
        const previous = spans.at(-1);
        if (previous?.selected === active) previous.text += text;
        else spans.push({ text, selected: active });
        column += stringWidth(text);
      }
      return spans;
    }),
    cursor: { x: cursor.x, y: cursor.y - top },
    top,
    maxTop,
    cursorVisible: cursor.y >= top && cursor.y < top + rows,
  };
}
