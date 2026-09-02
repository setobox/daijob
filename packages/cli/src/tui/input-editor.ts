import stringWidth from "string-width";

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export interface InputEditorState {
  graphemes: string[];
  cursor: number;
}

export interface CursorLayout {
  column: number;
  row: number;
}

export function splitGraphemes(value: string): string[] {
  return Array.from(graphemeSegmenter.segment(value), (segment) => segment.segment);
}

export function createInputEditor(value = ""): InputEditorState {
  const graphemes = splitGraphemes(value.replaceAll("\r\n", "\n").replaceAll("\r", "\n"));
  return { graphemes, cursor: graphemes.length };
}

export function inputValue(state: InputEditorState): string {
  return state.graphemes.join("");
}

export function insertInput(state: InputEditorState, value: string): InputEditorState {
  const insertedGraphemes = splitGraphemes(value.replaceAll("\r\n", "\n").replaceAll("\r", "\n"));

  if (insertedGraphemes.length === 0) {
    return state;
  }

  return {
    graphemes: [
      ...state.graphemes.slice(0, state.cursor),
      ...insertedGraphemes,
      ...state.graphemes.slice(state.cursor),
    ],
    cursor: state.cursor + insertedGraphemes.length,
  };
}

export function moveInputCursor(state: InputEditorState, delta: number): InputEditorState {
  return {
    ...state,
    cursor: Math.min(state.graphemes.length, Math.max(0, state.cursor + delta)),
  };
}

export function moveInputCursorTo(
  state: InputEditorState,
  position: "start" | "end",
): InputEditorState {
  return {
    ...state,
    cursor: position === "start" ? 0 : state.graphemes.length,
  };
}

export function removeInputBackward(state: InputEditorState): InputEditorState {
  if (state.cursor === 0) {
    return state;
  }

  return {
    graphemes: [
      ...state.graphemes.slice(0, state.cursor - 1),
      ...state.graphemes.slice(state.cursor),
    ],
    cursor: state.cursor - 1,
  };
}

export function removeInputForward(state: InputEditorState): InputEditorState {
  if (state.cursor >= state.graphemes.length) {
    return state;
  }

  return {
    graphemes: [
      ...state.graphemes.slice(0, state.cursor),
      ...state.graphemes.slice(state.cursor + 1),
    ],
    cursor: state.cursor,
  };
}

export function splitInputAtCursor(state: InputEditorState): {
  before: string;
  cursorCharacter: string;
  after: string;
} {
  return {
    before: state.graphemes.slice(0, state.cursor).join(""),
    cursorCharacter: state.graphemes[state.cursor] ?? " ",
    after: state.graphemes.slice(state.cursor + 1).join(""),
  };
}

export function getCursorLayout(
  state: InputEditorState,
  lineWidth: number,
  prefixWidth = 0,
): CursorLayout {
  const width = Math.max(1, lineWidth);
  let row = 0;
  let column = Math.min(prefixWidth, width - 1);

  for (const grapheme of state.graphemes.slice(0, state.cursor)) {
    if (grapheme === "\n") {
      row += 1;
      column = 0;
      continue;
    }

    const graphemeWidth = stringWidth(grapheme);

    if (column > 0 && column + graphemeWidth > width) {
      row += 1;
      column = 0;
    }

    column += graphemeWidth;

    if (column >= width) {
      row += Math.floor(column / width);
      column %= width;
    }
  }

  return { column, row };
}
