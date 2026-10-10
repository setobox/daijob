import { useState } from "react";
import { Box, Text } from "ink";
import type { ConfirmedFact, ProfileContent } from "./contracts.ts";
import { contentFromFields, formFields, labels, personalFields } from "./forms.ts";
import { editor, editKey, insertText, type Editor } from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput } from "../../terminal/input.tsx";

export function ProfileForm({
  type,
  fact,
  columns,
  rows,
  onSave,
  onClose,
}: {
  type: ProfileContent["type"];
  fact?: ConfirmedFact;
  columns: number;
  rows: number;
  onSave: (content: ProfileContent) => void;
  onClose: () => void;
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
  const field = fields[index];
  const value = (field && values[field]) || editor();
  function update(next: Editor) {
    if (field) setValues((previous) => ({ ...previous, [field]: next }));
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
      if (key.eventType === "release") return;
      if (key.escape) {
        onClose();
        return;
      }
      if (key.ctrl && input === "s") {
        save();
        return;
      }
      if (key.tab) {
        setIndex(
          (previous) => (previous + (key.shift ? fields.length + 1 : 1)) % (fields.length + 2),
        );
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
      if (field) update(editKey(value, input, key));
    },
    (text) => {
      if (field && field !== "field") update(insertText(value, text));
    },
    columns >= 24 && rows >= 12,
  );
  if (columns < 24 || rows < 12) return <Text>请放大终端至 24×12。Ctrl+C 退出。</Text>;
  const inputRows = Math.max(1, rows - 9);
  return (
    <Box flexDirection="column" width={columns} height={rows}>
      <Text bold wrap="truncate">
        {fact ? "编辑" : "新增"}
        {labels[type]} · 来源：用户自述
      </Text>
      <Text wrap="truncate">
        {fields.map((key, i) => `${i === index ? "▶" : ""}${labels[key]}`).join(" · ")}
      </Text>
      <Text wrap="truncate">未知项留空；保存即确认本人填写的内容。</Text>
      <Text color="cyan" wrap="truncate">
        {field ? `${index + 1}/${fields.length} ${labels[field]}` : "操作"}
      </Text>
      {field === "field" ? (
        <Box height={inputRows}>
          <Text>{labels[value.text]}（←/→ 选择）</Text>
        </Box>
      ) : (
        <EditorView
          value={value}
          columns={columns}
          rows={inputRows}
          top={4}
          active={Boolean(field)}
        />
      )}
      <Text wrap="truncate">
        {index === fields.length ? "▶ " : ""}[保存]　{index === fields.length + 1 ? "▶ " : ""}[取消]
      </Text>
      <Text color="red" wrap="truncate">
        {error || " "}
      </Text>
      <Text wrap="truncate">Tab/Shift+Tab 字段 · Enter 换行</Text>
      <Text wrap="truncate">Ctrl+S 保存 · Esc 取消并返回</Text>
    </Box>
  );
}
