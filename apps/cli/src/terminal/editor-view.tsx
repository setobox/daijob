import { Box, Text, useCursor } from "ink";
import { type Editor } from "@daijob/core";
import { editorView } from "./editor.ts";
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
  placeholder,
  label = "多行输入",
  muted = true,
}: {
  value: Editor;
  columns: number;
  rows: number;
  top: number;
  active: boolean;
  left?: number;
  viewportTop?: number;
  placeholder?: string;
  label?: string;
  muted?: boolean;
}) {
  const view = editorView(value, columns, rows, viewportTop);
  const colors = useColors();
  return (
    <Box height={rows} flexDirection="column" aria-role="textbox" aria-label={label}>
      {view.selection.map((line, row) => (
        <Text key={row} {...(muted && colors.muted ? { color: colors.muted } : {})}>
          {!value.text && row === 0 && placeholder ? (
            <Text dimColor>{placeholder}</Text>
          ) : line.length ? (
            line.map((part, index) => (
              <Text key={index} inverse={part.selected}>
                {part.text}
              </Text>
            ))
          ) : (
            " "
          )}
        </Text>
      ))}
      {active && view.cursorVisible && <Cursor x={left + view.cursor.x} y={top + view.cursor.y} />}
    </Box>
  );
}
