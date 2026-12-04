import { useState, useImperativeHandle, type Ref } from "react";
import { Box, Text } from "ink";
import { editor, graphemes, type Editor } from "@daijob/core";
import { editKey, insertText } from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput, usePointer } from "../../terminal/input.tsx";
import { clamp, contains, fit, linkPositions, type Rect } from "../../terminal/layout.ts";
import { Links, useColors } from "../../terminal/surface.tsx";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { ProviderConfigSchema, type ProviderConfig, type CheckState } from "@daijob/core";

const types = ["openai-compatible", "openai", "anthropic", "google"] as const;
const scopes = ["profile-without-contacts", "conversation"] as const;
const images = ["unknown", "supported", "unsupported"] as const;
const imageLabels = { unknown: "未知", supported: "支持（用户核实）", unsupported: "不支持" };
export type ProviderDraft = {
  type: ProviderConfig["type"];
  endpoint: Editor;
  model: Editor;
  credential: Editor;
  sendingScope: ProviderConfig["sendingScope"];
  imageInput: ProviderConfig["capabilities"]["imageInput"];
  index: number;
  top: number;
  error: string;
};
export function providerDraft(config?: ProviderConfig): ProviderDraft {
  return {
    type: config?.type ?? "openai-compatible",
    endpoint: editor(config?.endpoint ?? ""),
    model: editor(config?.model ?? ""),
    credential: editor(config?.credential.kind === "env" ? config.credential.name : ""),
    sendingScope: config?.sendingScope ?? "profile-without-contacts",
    imageInput: config?.capabilities.imageInput ?? "unknown",
    index: 0,
    top: 0,
    error: "",
  };
}
export function draftFields(draft: ProviderDraft) {
  return {
    type: draft.type,
    endpoint: draft.endpoint.text,
    model: draft.model.text,
    credential: draft.credential.text.trim()
      ? { kind: "env" as const, name: draft.credential.text.trim() }
      : { kind: "none" as const },
    sendingScope: draft.sendingScope,
    capabilities: {
      streaming: "unknown" as const,
      structuredOutput: "unknown" as const,
      cancellation: "unknown" as const,
      imageInput: draft.imageInput,
    },
  };
}
export function ProviderForm({
  ref,
  draft,
  onChange,
  onSave,
  onCheck,
  onCancelCheck,
  onClose,
  onNavigate,
  onCommands,
  onOutsideMouse,
  rect,
  check,
  active,
}: {
  ref?: Ref<{ onMouse: (event: MouseEvent) => void }>;
  draft: ProviderDraft;
  onChange: (draft: ProviderDraft) => void;
  onSave: (fields: ReturnType<typeof draftFields>) => void;
  onCheck: (fields: ReturnType<typeof draftFields>) => void;
  onCancelCheck: () => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onCommands: () => void;
  onOutsideMouse: (event: MouseEvent) => void;
  rect: Rect;
  check: CheckState;
  active: boolean;
}) {
  const colors = useColors();
  const pointer = usePointer();
  const [actionIndex, setActionIndex] = useState(-1);
  const areaHeight = Math.max(1, rect.height - 2);
  const values = [
    draft.type,
    draft.endpoint.text,
    draft.model.text,
    draft.credential.text
      ? "•".repeat(graphemes(draft.credential.text).length)
      : "（空：不使用凭据）",
    draft.sendingScope === "conversation" ? "仅本会话消息与附件" : "本会话＋资料（排除电话／邮箱）",
    imageLabels[draft.imageInput],
  ];
  const labels = [
    "服务类型 ←→",
    "Endpoint",
    "模型",
    "凭据环境变量名",
    "发送范围 ←→",
    "图片能力 ←→",
  ];
  const rows = labels.flatMap((label, index) => [
    {
      index,
      text: `${index === draft.index && actionIndex === -1 ? "› " : "  "}${label}`,
      value: false,
    },
    { index, text: `  ${values[index] || "（未填写）"}`, value: true },
  ]);
  const top = clamp(draft.top, rows.length - areaHeight);
  const actions = [
    { id: "save", label: "保存 Ctrl+S" },
    { id: "check", label: "检查连接" },
    { id: "cancel", label: "取消检查" },
    { id: "back", label: "返回" },
  ];
  const actionRect = { ...rect, y: rect.y + areaHeight, height: 1 };
  const visibleActions = rect.width < 50 ? [actions[Math.max(0, actionIndex)]!] : actions;
  function update(change: Partial<ProviderDraft>) {
    onChange({ ...draft, ...change, error: change.error ?? "" });
  }
  function focus(index: number) {
    setActionIndex(-1);
    const start = index * 2;
    update({
      index,
      top: start < top ? start : start + 1 >= top + areaHeight ? start + 2 - areaHeight : top,
    });
  }
  function cycle(direction: -1 | 1) {
    const next = <T extends string>(items: readonly T[], value: T) =>
      items[(items.indexOf(value) + direction + items.length) % items.length]!;
    if (draft.index === 0) update({ type: next(types, draft.type) });
    if (draft.index === 4) update({ sendingScope: next(scopes, draft.sendingScope) });
    if (draft.index === 5) update({ imageInput: next(images, draft.imageInput) });
  }
  function action(id: string | undefined) {
    if (id === "back") onClose();
    if (id === "cancel") onCancelCheck();
    if (id === "save" || id === "check") {
      const fields = draftFields(draft);
      const parsed = ProviderConfigSchema.omit({ id: true, revision: true }).safeParse(fields);
      if (!parsed.success) {
        const field = parsed.error.issues[0]?.path[0];
        const index =
          field === "endpoint" ? 1 : field === "model" ? 2 : field === "credential" ? 3 : 0;
        const error =
          index === 1
            ? "Endpoint 需为 HTTP(S)，不能包含凭据或查询"
            : index === 2
              ? "填写有效模型名称，不填写凭据"
              : "填写大写环境变量名，不填写明文密钥";
        focus(index);
        onChange({ ...draft, index, top: index * 2, error });
        return;
      }
      try {
        if (id === "save") onSave(fields);
        else onCheck(fields);
      } catch {
        update({ error: "配置保存失败或已被其他进程修改；输入保留，请重新打开后重试" });
      }
    }
  }
  function edit(value: Editor) {
    const field =
      draft.index === 1
        ? "endpoint"
        : draft.index === 2
          ? "model"
          : draft.index === 3
            ? "credential"
            : null;
    if (field) update({ [field]: value });
  }
  useTerminalInput(
    (text, key) => {
      if (key.ctrl && text === "p") {
        onCommands();
        return;
      }
      if (key.ctrl && text === "x") {
        onCancelCheck();
        return;
      }
      if (key.tab) {
        onNavigate(key.shift ? -1 : 1);
        return;
      }
      if (key.escape) {
        onClose();
        return;
      }
      if (key.ctrl && text === "s") {
        action("save");
        return;
      }
      if (key.upArrow || key.downArrow) {
        if (actionIndex >= 0 && key.upArrow) focus(5);
        else if (draft.index === 5 && key.downArrow) setActionIndex(0);
        else focus(Math.max(0, Math.min(5, draft.index + (key.upArrow ? -1 : 1))));
        return;
      }
      if (actionIndex >= 0) {
        if (key.leftArrow || key.rightArrow)
          setActionIndex(clamp(actionIndex + (key.leftArrow ? -1 : 1), actions.length - 1));
        if (key.return) action(actions[actionIndex]?.id);
        return;
      }
      if ([0, 4, 5].includes(draft.index)) {
        if (key.leftArrow || key.rightArrow || key.return) cycle(key.leftArrow ? -1 : 1);
      } else
        edit(
          editKey(
            draft.index === 1 ? draft.endpoint : draft.index === 2 ? draft.model : draft.credential,
            text,
            key,
          ),
        );
    },
    (text) => {
      if (actionIndex >= 0) return;
      const value =
        draft.index === 1 ? draft.endpoint : draft.index === 2 ? draft.model : draft.credential;
      edit(insertText(value, text));
    },
    active,
    onMouse,
  );
  function onMouse(event: MouseEvent) {
    if (!contains(rect, event.x, event.y)) {
      onOutsideMouse(event);
      return;
    }
    if (event.kind === "wheel") {
      update({ top: clamp(top + event.direction * 2, rows.length - areaHeight) });
      return;
    }
    if (event.kind !== "click") return;
    if (contains(actionRect, event.x, event.y))
      action(
        linkPositions(visibleActions, actionRect).find((item) =>
          contains(item.rect, event.x, event.y),
        )?.id,
      );
    else {
      const row = rows[top + event.y - rect.y];
      if (row) focus(row.index);
    }
  }
  useImperativeHandle(ref, () => ({ onMouse }));
  return (
    <Box height={rect.height} flexDirection="column">
      <Box height={areaHeight} flexDirection="column" overflow="hidden">
        {rows.slice(top, top + areaHeight).map((row, offset) => {
          const field =
            row.index === 1
              ? draft.endpoint
              : row.index === 2
                ? draft.model
                : row.index === 3
                  ? draft.credential
                  : null;
          const shown =
            field && row.index === 3
              ? { ...field, text: "•".repeat(graphemes(field.text).length) }
              : field;
          return row.value && shown && row.index === draft.index && actionIndex === -1 ? (
            <EditorView
              key={top + offset}
              value={shown}
              columns={rect.width - 2}
              rows={1}
              left={rect.x + 2}
              top={rect.y + offset}
              active={active}
            />
          ) : (
            <Text
              key={top + offset}
              wrap="truncate"
              bold={
                row.index === draft.index ||
                Boolean(
                  pointer &&
                  contains({ ...rect, y: rect.y + offset, height: 1 }, pointer.x, pointer.y),
                )
              }
              {...(colors.muted ? { color: colors.muted } : {})}
            >
              {fit(row.text, rect.width)}
            </Text>
          );
        })}
      </Box>
      <Links
        links={visibleActions}
        rect={actionRect}
        {...(actionIndex >= 0 ? { selected: actions[actionIndex]!.id } : {})}
      />
      <Text
        wrap="truncate"
        {...(draft.error && colors.error
          ? { color: colors.error }
          : colors.muted
            ? { color: colors.muted }
            : {})}
      >
        {fit(
          draft.error || check.message || "↑↓ 字段 · ←→ 选项 · 凭据只存环境变量引用",
          rect.width,
        )}
      </Text>
    </Box>
  );
}
