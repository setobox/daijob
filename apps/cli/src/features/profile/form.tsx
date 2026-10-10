import { useState } from "react";
import { Box, Text } from "ink";
import type { ConfirmedFact, ProfileContent } from "./contracts.ts";
import { contentFromFields, formFields, labels, personalFields } from "./forms.ts";
import { editor, editorView, editKey, insertText, type Editor } from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput } from "../../terminal/input.tsx";
import { moveLogicalLine } from "../../terminal/navigation.ts";
import { contains, contentRect, type Rect } from "../../terminal/layout.ts";

export function ProfileForm({
  type,
  fact,
  columns,
  rows,
  onSave,
  onClose,
  active = true,
}: {
  type: ProfileContent["type"];
  fact?: ConfirmedFact;
  columns: number;
  rows: number;
  onSave: (content: ProfileContent) => void;
  onClose: () => void;
  active?: boolean;
}) {
  const fields = formFields[type];
  const [values, setValues] = useState<Record<string, Editor>>(() =>
    Object.fromEntries(
      fields.map((key) => {
        const value = fact
          ? Object.entries(fact.content).find(([name]) => name === key)?.[1]
          : undefined;
        return [key, editor(value ?? (key === "field" ? "name" : ""))];
      }),
    ),
  );
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [viewportTop, setViewportTop] = useState<number | undefined>();
  const field = fields[index];
  const value = (field && values[field]) || editor();
  const panel: Rect = {
    x: 0,
    y: fields.length + 1,
    width: columns,
    height: Math.max(4, rows - fields.length - 4),
  };
  const inputRect = contentRect(panel);
  const saveRect: Rect = { x: 0, y: rows - 3, width: Math.floor(columns / 2), height: 1 };
  const cancelRect: Rect = {
    x: saveRect.width,
    y: rows - 3,
    width: columns - saveRect.width,
    height: 1,
  };
  function update(next: Editor) {
    if (field) setValues((previous) => ({ ...previous, [field]: next }));
  }
  function focus(next: number) {
    setIndex(Math.max(0, Math.min(fields.length + 1, next)));
    setViewportTop(undefined);
  }
  function save() {
    try {
      onSave(
        contentFromFields(
          type,
          Object.fromEntries(Object.entries(values).map(([key, state]) => [key, state.text])),
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败，输入已保留");
    }
  }
  useTerminalInput(
    (input, key) => {
      if (key.escape) {
        onClose();
        return;
      }
      if (key.ctrl && input === "s") {
        save();
        return;
      }
      if (key.tab) {
        focus((index + (key.shift ? fields.length + 1 : 1)) % (fields.length + 2));
        return;
      }
      if (key.upArrow || key.downArrow) {
        const direction = key.upArrow ? -1 : 1;
        const result =
          field && field !== "field"
            ? moveLogicalLine(value, direction)
            : ({ kind: "boundary" } as const);
        if (result.kind === "handled") {
          update(result.value);
          setViewportTop(undefined);
        } else focus(index + direction);
        return;
      }
      if (index === fields.length && key.return) {
        save();
        return;
      }
      if (index === fields.length + 1 && key.return) {
        onClose();
        return;
      }
      if (field === "field") {
        if (key.leftArrow || key.rightArrow || key.return) {
          const current = personalFields.findIndex((name) => name === value.text);
          update(
            editor(personalFields[(current + (key.leftArrow ? 4 : 1)) % personalFields.length]),
          );
        }
        return;
      }
      if (field) {
        update(editKey(value, input, key));
        setViewportTop(undefined);
      }
    },
    (text) => {
      if (field && field !== "field") {
        update(insertText(value, text));
        setViewportTop(undefined);
      }
    },
    active && columns >= 24 && rows >= 12,
    (event) => {
      if (event.kind === "wheel") {
        if (field && field !== "field" && contains(panel, event.x, event.y)) {
          const view = editorView(value, inputRect.width, inputRect.height, viewportTop);
          setViewportTop(Math.max(0, Math.min(view.maxTop, view.top + event.direction * 3)));
        }
        return;
      }
      if (event.y >= 1 && event.y <= fields.length && event.x >= 0 && event.x < columns) {
        focus(event.y - 1);
        return;
      }
      if (contains(saveRect, event.x, event.y)) {
        save();
        return;
      }
      if (contains(cancelRect, event.x, event.y)) {
        onClose();
        return;
      }
      if (contains(panel, event.x, event.y)) {
        if (!field) focus(fields.length - 1);
        else if (field === "field") {
          const current = personalFields.findIndex((name) => name === value.text);
          update(editor(personalFields[(current + 1) % personalFields.length]));
        }
      }
    },
  );
  if (columns < 24 || rows < 12) return <Text>请放大终端至 24×12。Ctrl+C 退出。</Text>;
  return (
    <Box flexDirection="column" width={columns} height={rows}>
      <Text bold wrap="truncate">
        {fact ? "编辑" : "新增"}
        {labels[type]} · 来源：用户自述
      </Text>
      {fields.map((key, i) => (
        <Text key={key} bold={index === i} wrap="truncate">
          {index === i ? "▶ 当前 " : "  "}
          {labels[key]}
        </Text>
      ))}
      <Box
        width={panel.width}
        height={panel.height}
        flexDirection="column"
        borderStyle="single"
        borderColor={field ? "cyan" : "gray"}
      >
        <Text bold={Boolean(field)} wrap="truncate">
          {field ? `▶ 当前 · ${labels[field]}` : "操作"}
        </Text>
        {field === "field" ? (
          <Text wrap="truncate">{labels[value.text]}（←/→ 或点击选择）</Text>
        ) : (
          <EditorView
            value={value}
            columns={inputRect.width}
            rows={inputRect.height}
            left={inputRect.x}
            top={inputRect.y}
            active={active && Boolean(field)}
            {...(viewportTop === undefined ? {} : { viewportTop })}
          />
        )}
      </Box>
      <Box height={1}>
        <Box width={saveRect.width}>
          <Text bold={index === fields.length} wrap="truncate">
            {index === fields.length ? "▶ 当前" : ""}[保存]
          </Text>
        </Box>
        <Box width={cancelRect.width}>
          <Text bold={index === fields.length + 1} wrap="truncate">
            {index === fields.length + 1 ? "▶ 当前" : ""}[取消]
          </Text>
        </Box>
      </Box>
      <Text color="red" wrap="truncate">
        {error || "未知可选项留空；保存即确认本人输入"}
      </Text>
      <Text wrap="truncate">↑/↓ 行或字段 · Ctrl+S 保存 · Esc 取消</Text>
    </Box>
  );
}
