import { Box, Text, useInput, usePaste, useWindowSize } from "ink";
import { useRef, useState } from "react";
import type { PendingInteraction } from "../domain/index.js";
import {
  createInputEditor,
  inputValue,
  insertInput,
  moveInputCursor,
  removeInputBackward,
  removeInputForward,
} from "./input-editor.js";
import { InputField } from "./input-field.js";

export interface ShellInteractionProps {
  interaction: PendingInteraction;
  onComplete(this: void, value: unknown): void;
}
/** One compact prompt; the caller owns the transaction and resolves all subsequent steps. */
export function ShellInteraction({ interaction, onComplete }: ShellInteractionProps) {
  const size = useWindowSize();
  const [index, setIndex] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState<string[]>(
    interaction.kind === "multi-select" ? interaction.initialOptionIds : [],
  );
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const done = useRef(false);
  const [editor, setEditor] = useState(
    createInputEditor(
      interaction.kind === "form" ? (interaction.fields[0]?.initialValue ?? "") : "",
    ),
  );
  function finish(value: unknown) {
    if (!done.current) {
      done.current = true;
      onComplete(value);
    }
  }
  usePaste((text) => setEditor((current) => insertInput(current, text)), {
    isActive: interaction.kind === "form",
  });
  useInput((character, key) => {
    if (done.current) return;
    if (key.escape || (key.ctrl && character === "c")) {
      finish(interaction.kind === "confirm" ? false : undefined);
      return;
    }
    if (interaction.kind === "form") {
      const field = interaction.fields[index]!;
      if (key.return) {
        const value = inputValue(editor);
        if (field.required && !value.trim()) {
          setError(`请填写${field.label}。`);
          return;
        }
        const next = { ...values, [field.id]: value };
        if (index === interaction.fields.length - 1) finish(next);
        else {
          setValues(next);
          setIndex(index + 1);
          setEditor(
            createInputEditor(
              next[interaction.fields[index + 1]!.id] ??
                interaction.fields[index + 1]!.initialValue ??
                "",
            ),
          );
          setError("");
        }
      } else if (key.upArrow && index > 0) {
        setValues({ ...values, [field.id]: inputValue(editor) });
        setIndex(index - 1);
        setEditor(
          createInputEditor(
            values[interaction.fields[index - 1]!.id] ??
              interaction.fields[index - 1]!.initialValue ??
              "",
          ),
        );
      } else if (key.leftArrow || key.rightArrow)
        setEditor(moveInputCursor(editor, key.leftArrow ? -1 : 1));
      else if (key.backspace || key.delete)
        setEditor(key.backspace ? removeInputBackward(editor) : removeInputForward(editor));
      else if (key.ctrl && character === "u") setEditor(createInputEditor());
      else if (character && !key.ctrl && !key.meta) setEditor(insertInput(editor, character));
      return;
    }
    if (interaction.kind === "confirm") {
      if (key.upArrow || key.downArrow) setConfirmed(!confirmed);
      else if (key.return) finish(confirmed);
      return;
    }
    if (key.upArrow || key.downArrow)
      setIndex(
        Math.max(0, Math.min(interaction.options.length - 1, index + (key.upArrow ? -1 : 1))),
      );
    else if (character === " " && interaction.kind === "multi-select") {
      const id = interaction.options[index]!.id;
      setSelected(
        selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id],
      );
    } else if (key.return) {
      if (interaction.kind === "multi-select") {
        if (
          selected.length < (interaction.minimumSelections ?? 0) ||
          selected.length > (interaction.maximumSelections ?? Infinity)
        ) {
          setError("请选择符合数量要求的内容。");
          return;
        }
        finish(selected);
      } else finish(interaction.options[index]!.id);
    }
  });
  const start = Math.max(0, index - 3);
  return (
    <Box flexDirection="column" width={Math.max(20, size.columns)}>
      <Text bold>{interaction.title}</Text>
      <Text>{interaction.message}</Text>
      {interaction.kind === "form" ? (
        <>
          <Text>
            {index + 1} / {interaction.fields.length} · {interaction.fields[index]!.label}
          </Text>
          <InputField
            editor={editor}
            active
            disabled={false}
            width={Math.max(20, size.columns)}
            height={3}
            appearance="plain"
            label={interaction.fields[index]!.label}
          />
        </>
      ) : interaction.kind === "confirm" ? (
        <>
          <Text>
            {confirmed ? "› " : "  "}
            {interaction.confirmLabel ?? "确认"}
          </Text>
          <Text>
            {confirmed ? "  " : "› "}
            {interaction.cancelLabel ?? "取消"}
          </Text>
        </>
      ) : (
        interaction.options.slice(start, start + 5).map((option, offset) => (
          <Text key={option.id}>
            {start + offset === index ? "› " : "  "}
            {interaction.kind === "multi-select"
              ? selected.includes(option.id)
                ? "[✓] "
                : "[ ] "
              : ""}
            {option.label}
          </Text>
        ))
      )}
      {error ? <Text color="yellow">{error}</Text> : null}
      <Text dimColor>Enter 确认 · ↑↓ 选择 · Space 多选 · Esc / Ctrl+C 取消</Text>
    </Box>
  );
}
