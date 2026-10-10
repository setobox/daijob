import { Box, Text, useCursor } from "ink";
import { editorView, type Editor } from "./editor.ts";

export function EditorView({
  value,
  columns,
  rows,
  top,
  active,
  left = 0,
  viewportTop,
}: {
  value: Editor;
  columns: number;
  rows: number;
  top: number;
  active: boolean;
  left?: number;
  viewportTop?: number;
}) {
  const view = editorView(value, columns, rows, viewportTop);
  const { setCursorPosition } = useCursor();
  // Ink 8 captures this ref in its insertion effect before painting the same frame.
  setCursorPosition(
    active && view.cursorVisible ? { x: left + view.cursor.x, y: top + view.cursor.y } : undefined,
  );
  return (
    <Box height={rows} flexDirection="column" aria-role="textbox" aria-label="多行输入">
      <Text>{view.lines.join("\n") || " "}</Text>
    </Box>
  );
}
