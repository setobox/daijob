import { Box, Text } from "ink";
import type { Job } from "@daijob/core";
import { editor, type Editor } from "@daijob/core";
import { editorView, editKey, insertText, selectedText } from "../../terminal/editor.ts";
import { useRef, useState } from "react";
import { cursorAt } from "../../terminal/message.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput } from "../../terminal/input.tsx";
import { clamp, contains, fit, linkPositions, type Rect } from "../../terminal/layout.ts";
import { Links } from "../../terminal/surface.tsx";
import type { MouseEvent } from "../../terminal/mouse.ts";

export type JobDraft = {
  name: Editor;
  text: Editor;
  field: "name" | "text";
  expectedRevision: number | null;
  original: Job["jd"];
  error: string;
};
export function jobDraft(job?: Job, jd = job?.jd ?? null): JobDraft {
  return {
    name: editor(job?.name ?? ""),
    text: editor(jd?.text ?? ""),
    field: job ? "text" : "name",
    expectedRevision: job?.revision ?? null,
    original: jd,
    error: "",
  };
}
export function JobEditor({
  draft,
  rect,
  onChange,
  onSave,
  onClose,
  onNavigate,
  onOutsideMouse,
}: {
  draft: JobDraft;
  rect: Rect;
  onChange: (draft: JobDraft) => void;
  onSave: () => void;
  onClose: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onOutsideMouse: (event: MouseEvent) => void;
}) {
  const [viewportTop, setViewportTop] = useState<number | undefined>();
  const dragging = useRef(false);
  const value = draft[draft.field];
  const area = { ...rect, y: rect.y + 1, height: Math.max(1, rect.height - 2) };
  const actions = { ...rect, y: rect.y + rect.height - 1, height: 1 };
  const links = [
    { id: "save", label: "确认保存" },
    { id: "field", label: "切换字段" },
    { id: "back", label: "暂离" },
  ];
  const view = editorView(value, area.width, area.height, viewportTop);
  const change = (value: Editor) => {
    setViewportTop(undefined);
    onChange({ ...draft, [draft.field]: value, error: "" });
  };
  const switchField = () => {
    setViewportTop(undefined);
    onChange({ ...draft, field: draft.field === "name" ? "text" : "name" });
  };
  useTerminalInput(
    (text, key) => {
      if (key.tab) onNavigate(key.shift ? -1 : 1);
      else if (key.escape) onClose();
      else if (key.ctrl && text === "s") onSave();
      else if (key.pageUp || key.pageDown)
        setViewportTop(clamp(view.top + (key.pageUp ? -area.height : area.height), view.maxTop));
      else if ((key.ctrl && text === "n") || (key.return && draft.field === "name")) switchField();
      else change(editKey(value, text, key));
    },
    (text) => change(insertText(value, text)),
    true,
    (event) => {
      if (event.kind === "up") {
        dragging.current = false;
        return;
      }
      if (!contains(rect, event.x, event.y)) {
        onOutsideMouse(event);
        return;
      }
      if (contains(area, event.x, event.y)) {
        if (event.kind === "wheel")
          setViewportTop(clamp(view.top + event.direction * 3, view.maxTop));
        else if (event.kind === "click" || (event.kind === "drag" && dragging.current)) {
          const cursor = cursorAt(value, area.width, event.x - area.x, event.y - area.y + view.top);
          onChange({
            ...draft,
            [draft.field]: {
              ...value,
              cursor,
              ...(event.kind === "drag"
                ? { anchor: value.anchor ?? value.cursor }
                : { anchor: undefined }),
            },
          });
          dragging.current = true;
        }
        return;
      }
      if (event.kind !== "click") return;
      const id = linkPositions(links, actions).find((link) =>
        contains(link.rect, event.x, event.y),
      )?.id;
      if (id === "save") onSave();
      else if (id === "field" || event.y === rect.y) switchField();
      else if (id === "back") onClose();
    },
    () => selectedText(value),
  );
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column">
      <Text wrap="truncate">
        {fit(
          draft.error ||
            `${draft.field === "name" ? "岗位 / 名称" : `JD / ${draft.name.text || "待命名岗位"}`} · 核对后 Ctrl+S 保存 · Ctrl+N 切换`,
          rect.width,
        )}
      </Text>
      <EditorView
        value={value}
        columns={area.width}
        rows={area.height}
        left={area.x}
        top={area.y}
        {...(viewportTop === undefined ? {} : { viewportTop })}
        label={draft.field === "name" ? "岗位名称" : "核对 JD 原文"}
        active
      />
      <Links links={links} rect={actions} />
    </Box>
  );
}
