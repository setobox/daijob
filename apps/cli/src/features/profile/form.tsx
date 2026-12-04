import stringWidth from "string-width";
import { useEffect, useEffectEvent, useImperativeHandle, useRef, type Ref } from "react";
import { Box, Text } from "ink";
import { ProfileContentSchema, type ConfirmedFact, type ProfileContent } from "@daijob/core";
import {
  contentFromFields,
  describeContent,
  formFields,
  labels,
  personalFields,
  personalFieldLabels,
} from "@daijob/core";
import { editor, type Editor } from "@daijob/core";
import {
  editorView,
  editKey,
  insertText,
  layoutText,
  selectedText,
} from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput, usePointer } from "../../terminal/input.tsx";
import { moveLogicalLine } from "../../terminal/navigation.ts";
import { clamp, contains, fit, linkPositions, type Rect } from "../../terminal/layout.ts";
import { Links, useColors } from "../../terminal/surface.tsx";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { cursorAt } from "../../terminal/message.ts";

export type FormDraft = {
  values: Record<string, Editor>;
  index: number;
  top: number;
  error: string;
  invalidField: string | null;
  expanded: boolean;
  conflictOpen: boolean;
  editorTop: number | null;
};
export function createFormDraft(type: ProfileContent["type"], fact?: ConfirmedFact): FormDraft {
  return {
    values: Object.fromEntries(
      formFields[type].map((key) => {
        const value = fact
          ? Object.entries(fact.content).find(([name]) => name === key)?.[1]
          : undefined;
        return [key, editor(typeof value === "string" ? value : key === "field" ? "name" : "")];
      }),
    ),
    index: 0,
    top: 0,
    error: "",
    invalidField: null,
    expanded: false,
    conflictOpen: false,
    editorTop: null,
  };
}
const padCells = (text: string, width: number) => {
  const clipped = fit(text, width);
  return clipped + " ".repeat(Math.max(0, width - stringWidth(clipped)));
};
const multiline = new Set([
  "value",
  "description",
  "contribution",
  "teamOutcome",
  "selfAssessment",
]);
export type ProfileFormHandle = { onMouse: (event: MouseEvent) => void };
export function ProfileForm({
  ref,
  type,
  fact,
  latest,
  rect,
  draft,
  onChange,
  onSave,
  onClose,
  onCommands,
  onOutsideMouse,
  errorColor,
  onNavigate,
  active = true,
  saveLabel = "保存修改",
}: {
  ref?: Ref<ProfileFormHandle>;
  type: ProfileContent["type"];
  fact?: ConfirmedFact;
  latest?: ConfirmedFact;
  rect: Rect;
  draft: FormDraft;
  onChange: (draft: FormDraft) => void;
  onSave: (content: ProfileContent) => void;
  onClose: (discard: boolean) => void;
  onCommands: () => void;
  onOutsideMouse: (event: MouseEvent) => void;
  active?: boolean;
  errorColor?: string | undefined;
  onNavigate: (direction: -1 | 1) => void;
  saveLabel?: string;
}) {
  const fields = formFields[type];
  const colors = useColors();
  const pointer = usePointer();
  const dragging = useRef(false);
  const field = fields[draft.index];
  const fieldLabel = (name: string) =>
    name === "value" && type === "personal"
      ? personalFieldLabels[
          personalFields.find((key) => key === draft.values.field?.text) ?? "name"
        ]
      : name === "name" && ["skill", "project", "education", "certificate"].includes(type)
        ? type === "skill"
          ? "技能名称"
          : type === "project"
            ? "项目名称"
            : type === "education"
              ? "学校名称"
              : "证书名称"
        : (labels[name]?.replace(/（.*）/, "") ?? name);
  const value = (field && draft.values[field]) || editor();
  const auxiliaryRows = rect.height >= 5 ? 2 : 0;
  const areaHeight = Math.max(1, rect.height - 1 - auxiliaryRows);
  const narrow = rect.width < 38;
  const labelWidth = 14;
  const conflict = Boolean(fact && latest && fact.revision !== latest.revision);
  const actionRect = { ...rect, y: rect.y + areaHeight, height: 1 };
  const actions = [
    { id: "save", label: saveLabel },
    { id: "cancel", label: "取消修改" },
  ];
  type FieldRow = { field: number; text: string; editor?: boolean };
  const fieldRows: FieldRow[] = [];
  for (const [i, name] of fields.entries()) {
    const current = draft.values[name] ?? editor();
    const active = i === draft.index;
    const label = fieldLabel(name);
    const display =
      name === "field"
        ? `${personalFieldLabels[personalFields.find((key) => key === current.text) ?? "name"]} ←→`
        : current.text || "（未填写）";
    if (narrow && type === "personal" && (name === "field" || !active)) {
      fieldRows.push({
        field: i,
        text: `${active ? "› " : "  "}${label}：${display}`,
      });
    } else if (narrow || (active && draft.expanded)) {
      fieldRows.push({
        field: i,
        text: `${active ? "› " : "  "}${label}${draft.invalidField === name ? " · 必填" : ""}`,
      });
      const count =
        active && name !== "field"
          ? draft.expanded
            ? areaHeight - 1
            : Math.min(
                3,
                Math.max(1, areaHeight - 1),
                layoutText(current.text, rect.width - 3).lines.length,
              )
          : 1;
      for (let row = 0; row < Math.max(1, count); row++)
        fieldRows.push({
          field: i,
          text: display,
          ...(active && name !== "field" ? { editor: true } : {}),
        });
    } else
      fieldRows.push({
        field: i,
        text: `${padCells(`${active ? "› " : "  "}${label}`, labelWidth)}${display}`,
        ...(active && name !== "field" ? { editor: true } : {}),
      });
  }
  const first = fieldRows.findIndex((row) => row.field === draft.index);
  const requested = clamp(draft.top, fieldRows.length - areaHeight);
  const top = draft.expanded ? Math.max(0, first) : requested;
  const visible = fieldRows.slice(top, top + areaHeight);
  const editorStart = visible.findIndex((row) => row.editor);
  const editorRows = visible.filter((row) => row.editor).length;
  const editorRect = {
    x: rect.x + (narrow || draft.expanded ? 2 : labelWidth),
    y: rect.y + Math.max(0, editorStart),
    width: rect.width - (narrow || draft.expanded ? 2 : labelWidth),
    height: Math.max(1, editorRows),
  };
  function update(next: Partial<FormDraft>) {
    onChange({ ...draft, ...next });
  }
  const revealOnResize = useEffectEvent(() => {
    const needed = Math.min(
      areaHeight,
      fieldRows.filter((row) => row.field === draft.index).length,
    );
    if (field && (first < top || first + needed > top + areaHeight))
      update({ top: Math.max(0, first), editorTop: null });
  });
  useEffect(() => {
    revealOnResize();
  }, [rect.width, rect.height, draft.index, value.text]);
  function edit(next: Editor) {
    if (field)
      update({
        values: { ...draft.values, [field]: next },
        editorTop: null,
        ...(draft.invalidField === field ? { invalidField: null, error: "" } : {}),
      });
  }
  function focus(index: number) {
    const next = clamp(index, fields.length + 1);
    const row = fieldRows.findIndex((item) => item.field === next);
    update({
      index: next,
      expanded: false,
      editorTop: null,
      top: row < top ? Math.max(0, row) : row >= top + areaHeight ? row - areaHeight + 1 : top,
    });
  }
  function save() {
    const values = Object.fromEntries(
      Object.entries(draft.values).map(([key, state]) => [key, state.text.trim()]),
    );
    const result = ProfileContentSchema.safeParse({
      type,
      ...Object.fromEntries(Object.entries(values).filter(([, value]) => value)),
    });
    if (!result.success) {
      const key = String(result.error.issues[0]?.path[0]);
      const index = fields.indexOf(key);
      update({
        index: Math.max(0, index),
        top: Math.max(
          0,
          fieldRows.findIndex((row) => row.field === index),
        ),
        invalidField: key,
        error: `请填写有效的${fieldLabel(key)}`,
      });
      return;
    }
    try {
      onSave(contentFromFields(type, values));
    } catch (cause) {
      update({ error: cause instanceof Error ? cause.message : "保存失败，输入已保留" });
    }
  }
  useTerminalInput(
    (input, key) => {
      if (key.tab) {
        onNavigate(key.shift ? -1 : 1);
        return;
      }
      if (key.escape) {
        if (draft.conflictOpen) update({ conflictOpen: false });
        else if (draft.expanded) update({ expanded: false });
        else onClose(false);
        return;
      }
      if (key.ctrl && input === "p") {
        onCommands();
        return;
      }
      if (draft.conflictOpen) {
        if (key.upArrow || key.downArrow)
          update({ top: Math.max(0, draft.top + (key.upArrow ? -1 : 1)) });
        return;
      }
      if (key.ctrl && input === "s") {
        save();
        return;
      }
      if (key.ctrl && input === "o") {
        update({ conflictOpen: conflict, expanded: !conflict && !draft.expanded, top: 0 });
        return;
      }
      if ((key.upArrow || key.downArrow) && !key.shift && !key.ctrl) {
        const direction = key.upArrow ? -1 : 1;
        const result =
          field && field !== "field"
            ? moveLogicalLine(value, direction)
            : { kind: "boundary" as const };
        if (result.kind === "handled") edit(result.value);
        else focus(draft.index + direction);
        return;
      }
      if (!field) {
        if (key.return) {
          if (draft.index === fields.length) save();
          else onClose(true);
        }
        return;
      }
      if (field === "field") {
        if (key.return) focus(draft.index + 1);
        else if (key.leftArrow || key.rightArrow)
          edit(
            editor(
              personalFields[
                (personalFields.findIndex((name) => name === value.text) +
                  (key.leftArrow ? 4 : 1)) %
                  personalFields.length
              ],
            ),
          );
        return;
      }
      if (key.return && !multiline.has(field)) {
        focus(draft.index + 1);
        return;
      }
      edit(editKey(value, input, key));
    },
    (text) => {
      if (!draft.conflictOpen && field && field !== "field") edit(insertText(value, text));
    },
    active,
    onMouse,
    () => (field && !draft.conflictOpen ? selectedText(value) : ""),
  );
  useImperativeHandle(ref, () => ({ onMouse }));
  function onMouse(event: MouseEvent) {
    if (event.kind === "up") {
      dragging.current = false;
      return;
    }
    if (event.kind === "drag") {
      if (dragging.current) {
        const view = editorView(
          value,
          editorRect.width,
          editorRect.height,
          draft.editorTop ?? undefined,
        );
        edit({
          ...value,
          anchor: value.anchor ?? value.cursor,
          cursor: cursorAt(
            value,
            editorRect.width,
            event.x - editorRect.x,
            event.y - editorRect.y + view.top,
          ),
        });
      }
      return;
    }
    if (event.kind === "move" || event.kind === "right-click") return;
    if (event.kind === "click") dragging.current = false;
    if (!contains(rect, event.x, event.y)) {
      onOutsideMouse(event);
      return;
    }
    if (event.kind === "wheel") {
      if (editorStart >= 0 && contains(editorRect, event.x, event.y)) {
        const view = editorView(
          value,
          editorRect.width,
          editorRect.height,
          draft.editorTop ?? undefined,
        );
        update({ editorTop: clamp(view.top + event.direction * 3, view.maxTop) });
        return;
      }
      update({ top: Math.max(0, draft.top + event.direction * 3) });
      return;
    }
    if (draft.conflictOpen) {
      if (event.y === actionRect.y) update({ conflictOpen: false, top: 0 });
      return;
    }
    const action = linkPositions(actions, actionRect).find((item) =>
      contains(item.rect, event.x, event.y),
    );
    if (action) {
      if (action.id === "save") save();
      else onClose(true);
      return;
    }
    if (event.y === rect.y + rect.height - 2 && conflict) {
      update({ conflictOpen: true, top: 0 });
      return;
    }
    if (event.y === rect.y + rect.height - 1) {
      update({ expanded: !draft.expanded });
      return;
    }
    const row = visible[event.y - rect.y];
    if (row) {
      if (row.editor && contains(editorRect, event.x, event.y)) {
        const view = editorView(
          value,
          editorRect.width,
          editorRect.height,
          draft.editorTop ?? undefined,
        );
        const cursor = cursorAt(
          value,
          editorRect.width,
          event.x - editorRect.x,
          event.y - editorRect.y + view.top,
        );
        dragging.current = true;
        edit({
          ...value,
          cursor,
          anchor: cursor,
        });
        return;
      }
      if (fields[row.field] === "field" && row.field === draft.index)
        edit(
          editor(
            personalFields[
              (personalFields.findIndex((name) => name === value.text) + 1) % personalFields.length
            ],
          ),
        );
      else if (row.field === draft.index && multiline.has(field ?? ""))
        update({ expanded: !draft.expanded });
      else focus(row.field);
    }
  }
  if (draft.conflictOpen) {
    const diff = layoutText(
      `原修订 ${fact?.revision}\n${fact ? describeContent(fact.content) : ""}\n最新修订 ${latest?.revision}\n${latest ? describeContent(latest.content) : ""}\n本次输入仍保留；不会覆盖新修订。`,
      rect.width,
    ).lines;
    return (
      <Box height={rect.height} flexDirection="column">
        <Box height={areaHeight} flexDirection="column">
          <Text {...(colors.muted ? { color: colors.muted } : {})}>
            {diff
              .slice(
                clamp(draft.top, diff.length - areaHeight),
                clamp(draft.top, diff.length - areaHeight) + areaHeight,
              )
              .join("\n")}
          </Text>
        </Box>
        <Links links={[{ id: "back", label: "返回编辑（Esc / 点击）" }]} rect={actionRect} />
        <Text {...(colors.muted ? { color: colors.muted } : {})}>请核对最新内容后重新打开编辑</Text>
        <Text {...(colors.muted ? { color: colors.muted } : {})}>草稿已保留</Text>
      </Box>
    );
  }
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column">
      <Box height={areaHeight} flexDirection="column" overflow="hidden">
        {Array.from({ length: areaHeight }, (_, i) => {
          const row = visible[i];
          if (row?.editor) {
            if (i !== editorStart) return null;
            return (
              <Box key={`editor-${field}`} height={editorRows}>
                <Text bold>
                  {narrow || draft.expanded
                    ? "  "
                    : padCells(`› ${fieldLabel(field ?? "")}`, labelWidth)}
                </Text>
                <EditorView
                  value={value}
                  columns={editorRect.width}
                  rows={editorRect.height}
                  left={editorRect.x}
                  top={editorRect.y}
                  active={active}
                  muted={false}
                  label={fieldLabel(field ?? "")}
                  placeholder={fit(`填写${fieldLabel(field ?? "")}…`, editorRect.width)}
                  {...(draft.editorTop === null ? {} : { viewportTop: draft.editorTop })}
                />
              </Box>
            );
          }
          return (
            <Text
              key={i}
              bold={row?.field === draft.index}
              wrap="truncate"
              {...(colors.muted
                ? {
                    color:
                      row &&
                      pointer &&
                      contains({ ...rect, y: rect.y + i, height: 1 }, pointer.x, pointer.y)
                        ? colors.hoverText!
                        : colors.muted,
                  }
                : {})}
              inverse={Boolean(
                row &&
                pointer &&
                contains({ ...rect, y: rect.y + i, height: 1 }, pointer.x, pointer.y) &&
                !colors.hover,
              )}
              {...(row &&
              pointer &&
              contains({ ...rect, y: rect.y + i, height: 1 }, pointer.x, pointer.y) &&
              colors.hover
                ? { backgroundColor: colors.hover }
                : {})}
            >
              {fit(row?.text ?? " ", rect.width)}
            </Text>
          );
        })}
      </Box>
      <Links
        links={actions}
        rect={actionRect}
        selected={
          draft.index === fields.length ? "save" : draft.index === fields.length + 1 ? "cancel" : ""
        }
      />
      {auxiliaryRows > 0 && (
        <>
          <Text
            wrap="truncate"
            {...((draft.error ? errorColor : colors.muted)
              ? { color: draft.error ? errorColor! : colors.muted! }
              : {})}
          >
            {fit(
              draft.error ||
                (conflict
                  ? "资料已变更 · 点击查看差异 / Ctrl+O"
                  : type === "personal"
                    ? "←→ 切换信息；每项分别填写、保存"
                    : "填写上方字段；可选项可留空"),
              rect.width,
            )}
          </Text>
          <Text wrap="truncate" {...(colors.muted ? { color: colors.muted } : {})}>
            {fit(
              draft.expanded ? "Esc 收起 · Ctrl+S 保存" : "↑↓ 切字段 · Ctrl+S 保存 · Esc 暂离",
              rect.width,
            )}
          </Text>
        </>
      )}
    </Box>
  );
}
