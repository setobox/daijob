import { Box, Text, measureElement, useCursor, type DOMElement } from "ink";
import { useLayoutEffect, useRef, useState } from "react";
import { type InputEditorState } from "./input-editor.js";
import { layoutInput } from "./input-layout.js";
import { useBlinkingCursor } from "./native-cursor.js";

export interface InputFieldProps {
  editor: InputEditorState;
  active: boolean;
  disabled: boolean;
  width: number;
  label?: string;
  height?: number;
  secret?: boolean;
  appearance?: "bordered" | "plain";
  placeholder?: string;
}

export function InputField({
  editor,
  active,
  disabled,
  width,
  label = "消息输入框",
  height,
  secret = false,
  appearance = "bordered",
  placeholder,
}: InputFieldProps) {
  const bordered = appearance === "bordered";
  const inputBox = useRef<DOMElement | null>(null);
  const { setCursorPosition } = useCursor();
  const [metrics, setMetrics] = useState<ReturnType<typeof measureElement>>();
  const displayEditor = secret ? { ...editor, graphemes: editor.graphemes.map(() => "•") } : editor;
  const layout = layoutInput(
    displayEditor,
    metrics?.width ?? width - (bordered ? 6 : 2),
    height ?? 3,
  );
  useBlinkingCursor(active && !disabled);
  // Measure after layout, then publish the current cursor during render: Ink 7
  // commits the cursor intent before layout effects. Publishing in an effect lags a frame.
  useLayoutEffect(() => {
    if (!inputBox.current) return;
    const next = measureElement(inputBox.current);
    setMetrics((previous) =>
      previous?.x === next.x &&
      previous.y === next.y &&
      previous.width === next.width &&
      previous.height === next.height
        ? previous
        : next,
    );
  });
  // One native cursor only; no inverse-text imitation underneath it.
  if (active && !disabled && metrics) {
    const cursor = layout.cursor;
    setCursorPosition({ x: metrics.x + cursor.column, y: metrics.y + cursor.row });
  } else setCursorPosition(undefined);
  return (
    <Box
      width="100%"
      {...(bordered
        ? {
            borderStyle: "round" as const,
            borderColor: active && !disabled ? "cyan" : "gray",
            paddingX: 1,
          }
        : {})}
      flexShrink={0}
      height={layout.lines.length + (bordered ? 2 : 0)}
      minHeight={layout.lines.length + (bordered ? 2 : 0)}
      aria-role="textbox"
      aria-label={label}
      aria-state={{ disabled, multiline: !secret }}
    >
      <Text {...(active ? { color: "cyan" as const } : {})}>{bordered ? "› " : "> "}</Text>
      <Box
        ref={inputBox}
        flexDirection="column"
        flexGrow={1}
        flexShrink={1}
        flexBasis={0}
        height={layout.lines.length}
        overflow="hidden"
      >
        {editor.graphemes.length === 0 && !secret && (placeholder || !active || disabled) ? (
          <Text dimColor wrap="truncate-end">
            {placeholder || "输入消息…"}
          </Text>
        ) : (
          layout.lines.map((line, index) => (
            <Text key={index} wrap="truncate-end">
              {line || " "}
            </Text>
          ))
        )}
      </Box>
    </Box>
  );
}
