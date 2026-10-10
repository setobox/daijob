import stringWidth from "string-width";
import type { Key } from "ink";

const segmenter = new Intl.Segmenter("zh", { granularity: "grapheme" });
export const graphemes = (text: string): string[] =>
  Array.from(segmenter.segment(text), (part) => part.segment);
export type Editor = { text: string; cursor: number };
export const editor = (text = ""): Editor => ({ text, cursor: graphemes(text).length });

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
  const prefix = chars.slice(0, state.cursor).join("") + value;
  return { text: prefix + chars.slice(state.cursor).join(""), cursor: graphemes(prefix).length };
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
  if (key.leftArrow) return { ...state, cursor: Math.max(0, state.cursor - 1) };
  if (key.rightArrow) return { ...state, cursor: Math.min(chars.length, state.cursor + 1) };
  if (key.home || (key.ctrl && input === "a")) return { ...state, cursor: start };
  if (key.end || (key.ctrl && input === "e")) return { ...state, cursor: end };
  if (key.upArrow || key.downArrow) return moveEditorLine(state, key.upArrow ? -1 : 1);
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
  return {
    lines: layout.lines.slice(top, top + rows),
    cursor: { x: cursor.x, y: cursor.y - top },
    top,
    maxTop,
    cursorVisible: cursor.y >= top && cursor.y < top + rows,
  };
}
