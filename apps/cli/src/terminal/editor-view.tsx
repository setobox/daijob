import { Box, Text, useCursor } from "ink";
import { editorView, type Editor } from "./editor.ts";
import { useColors } from "./surface.tsx";

function Cursor({ x, y }: { x: number; y: number }) {
  const { setCursorPosition } = useCursor();
  setCursorPosition({ x, y });
  return null;
}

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
  const colors = useColors();
  return (
    <Box height={rows} flexDirection="column" aria-role="textbox" aria-label="多行输入">
      {view.selection.map((line, row) => (
        <Text key={row} {...(colors.muted ? { color: colors.muted } : {})}>
          {line.length
            ? line.map((part, index) => (
                <Text key={index} inverse={part.selected}>
                  {part.text}
                </Text>
              ))
            : " "}
        </Text>
      ))}
      {active && view.cursorVisible && <Cursor x={left + view.cursor.x} y={top + view.cursor.y} />}
    </Box>
  );
}
