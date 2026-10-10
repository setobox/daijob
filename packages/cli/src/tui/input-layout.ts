import stringWidth from "string-width";
import type { CursorLayout, InputEditorState } from "./input-editor.js";

/** Wrap rendered cells and locate the caret in the same pass. This avoids word
 * wrapping by Text disagreeing with a separate character-based cursor counter. */
export function layoutInput(editor: InputEditorState, width: number, maximumRows: number) {
  width = Math.max(2, Math.floor(width));
  maximumRows = Math.max(1, Math.floor(maximumRows));
  const lines = [""];
  let column = 0;
  let cursor: CursorLayout = { row: 0, column: 0 };
  for (let index = 0; index <= editor.graphemes.length; index += 1) {
    const original = editor.graphemes[index] ?? " "; // Reserve an end-of-input cursor cell.
    if (original === "\n") {
      if (index === editor.cursor)
        cursor = { row: lines.length - 1, column: Math.min(column, width - 1) };
      lines.push("");
      column = 0;
      continue;
    }
    const grapheme =
      original === "\t"
        ? " "
        : Array.from(original).some((character) => character.codePointAt(0)! < 32)
          ? ""
          : original;
    const size = stringWidth(grapheme);
    if (column + size > width) {
      lines.push("");
      column = 0;
    }
    if (index === editor.cursor) cursor = { row: lines.length - 1, column };
    lines[lines.length - 1] += grapheme;
    column += size;
  }
  const start = Math.max(0, cursor.row - maximumRows + 1);
  return {
    lines: lines.slice(start, start + maximumRows),
    cursor: { ...cursor, row: cursor.row - start },
  };
}
