import { Box, Text } from "ink";
import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { editor, type Editor } from "@daijob/core";
import {
  editKey,
  insertText,
  selectedText,
  layoutText,
  plainText,
  editorView,
} from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import {
  useClipboardFeedback,
  useCopyText,
  useTerminalInput,
  useExitHandler,
} from "../../terminal/input.tsx";
import { clamp, contains, linkPositions, type Rect } from "../../terminal/layout.ts";
import { Lines, Links } from "../../terminal/surface.tsx";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { cursorAt } from "../../terminal/message.ts";
import type { ProfileStore } from "@daijob/core";
import type { Resume } from "@daijob/core";
import type { ResumeView } from "./page.tsx";
import { defaultFilename, exportResume, type ExportResult } from "@daijob/core";

export type ExportDraft = {
  directory: Editor;
  filename: Editor;
  field: "filename" | "directory";
  phase: "idle" | "writing" | "ready";
  result: ExportResult | null;
  requestId: string | null;
  top: number;
};
export const newExportDraft = (title: string): ExportDraft => ({
  directory: editor(process.cwd()),
  filename: editor(defaultFilename(title)),
  field: "filename",
  phase: "idle",
  result: null,
  requestId: null,
  top: 0,
});
export function ResumeExportPage({
  store,
  resume,
  draft,
  rect,
  onChange,
  onBack,
  onNavigate,
  onOutsideMouse,
  onCommands,
}: {
  store: ProfileStore;
  resume: Resume;
  draft: ExportDraft;
  rect: Rect;
  onChange: Dispatch<SetStateAction<ResumeView>>;
  onBack: () => void;
  onNavigate: (direction: -1 | 1) => void;
  onOutsideMouse: (event: MouseEvent) => void;
  onCommands: () => void;
}) {
  const controller = useRef<AbortController | null>(null);
  const dragging = useRef(false);
  useEffect(() => () => controller.current?.abort(), []);
  const copy = useCopyText();
  const feedback = useClipboardFeedback();
  const busy = draft.phase !== "idle";
  useExitHandler(() => controller.current?.abort(), busy);
  const update = (change: Partial<ExportDraft>) =>
    onChange((view) => ({ ...view, export: { ...view.export!, ...change } }));
  const info = { ...rect, y: rect.y + 1, height: Math.max(1, rect.height - 6) };
  const fieldY = info.y + info.height;
  const fieldLinks = [
    { id: "filename", label: "文件名" },
    { id: "directory", label: "目录" },
  ];
  const fieldLabels = { ...rect, y: fieldY, height: 1, width: 12 };
  const fieldRect = { ...rect, y: fieldY + 1, height: 2 };
  const actionsRect = { ...rect, y: rect.y + rect.height - 1, height: 1 };
  const details = [
    `对象：${resume.title} · 修订 ${resume.plan.revision} · ${resume.plan.state.status === "confirmed" ? "已确认" : "需重新确认"}`,
    "格式：Markdown (.md) · UTF-8",
    `目录：${draft.directory.text}`,
    `文件名：${draft.filename.text}`,
    ...(draft.result?.status === "succeeded"
      ? [`已导出：${draft.result.path}`, ...(draft.result.warning ? [draft.result.warning] : [])]
      : draft.result
        ? [draft.result.message]
        : []),
    ...(feedback ? [feedback] : []),
  ];
  // Lines wraps the complete target and result; wheel / PageUp / PageDown expose long paths.
  const detailLines = details.flatMap((text) =>
    layoutText(plainText(text), rect.width).lines.map((text) => ({ text })),
  );
  const links = busy
    ? [{ id: "cancel", label: "取消" }]
    : draft.result?.status === "succeeded"
      ? [
          { id: "copy", label: "复制路径" },
          { id: "filename", label: "改名" },
          { id: "back", label: rect.width < 30 ? "返回" : "返回预览" },
        ]
      : [
          { id: "export", label: "导出" },
          { id: "directory", label: "目录" },
          { id: "back", label: rect.width < 30 ? "返回" : "返回预览" },
        ];
  function submit() {
    if (controller.current) return;
    const abort = new AbortController();
    controller.current = abort;
    const requestId = crypto.randomUUID();
    update({ phase: "writing", result: null, requestId });
    void exportResume({
      store,
      resumeId: resume.id,
      revision: resume.revision,
      directory: draft.directory.text,
      filename: draft.filename.text,
      signal: abort.signal,
      onStage: (stage) => {
        if (stage === "ready")
          onChange((view) =>
            view.export?.requestId === requestId
              ? { ...view, export: { ...view.export, phase: "ready" } }
              : view,
          );
      },
    }).then((result) => {
      controller.current = null;
      onChange((view) =>
        view.export?.requestId === requestId
          ? {
              ...view,
              export: {
                ...view.export,
                phase: "idle",
                result,
                top: Math.max(0, detailLines.length - info.height + 3),
              },
            }
          : view,
      );
    });
  }
  function action(id?: string) {
    if (id === "cancel") controller.current?.abort();
    else if (id === "back") onBack();
    else if (!busy && id === "export") submit();
    else if (!busy && (id === "filename" || id === "directory")) update({ field: id });
    else if (id === "copy" && draft.result?.status === "succeeded") copy?.(draft.result.path);
  }
  const edit = (value: Editor) => update({ [draft.field]: value, result: null });
  useTerminalInput(
    (text, key) => {
      if (key.escape) {
        if (busy) action("cancel");
        else onBack();
      } else if (key.tab) onNavigate(key.shift ? -1 : 1);
      else if (key.ctrl && text === "p") onCommands();
      else if (key.ctrl && text === "x") action("cancel");
      else if (key.ctrl && text === "s") action("export");
      else if (key.ctrl && text === "n" && !busy)
        update({ field: draft.field === "filename" ? "directory" : "filename" });
      else if (key.pageUp || key.pageDown)
        update({
          top: clamp(
            draft.top + (key.pageUp ? -info.height : info.height),
            detailLines.length - info.height,
          ),
        });
      else if (!busy) edit(editKey(draft[draft.field], text, key));
    },
    (text) => {
      if (!busy) edit(insertText(draft[draft.field], text));
    },
    true,
    (event) => {
      if (!contains(rect, event.x, event.y)) {
        onOutsideMouse(event);
        return;
      }
      if (
        !busy &&
        contains(fieldRect, event.x, event.y) &&
        (event.kind === "click" || (event.kind === "drag" && dragging.current))
      ) {
        const value = draft[draft.field];
        const viewport = editorView(value, fieldRect.width, fieldRect.height);
        const cursor = cursorAt(
          value,
          fieldRect.width,
          event.x - fieldRect.x,
          event.y - fieldRect.y + viewport.top,
        );
        const next = { ...value, cursor };
        if (event.kind === "drag") next.anchor = value.anchor ?? value.cursor;
        else delete next.anchor;
        edit(next);
        dragging.current = true;
        return;
      }
      if (event.kind === "up") dragging.current = false;
      if (event.kind === "wheel")
        update({ top: clamp(draft.top + event.direction * 3, detailLines.length - info.height) });
      else if (event.kind === "click")
        action(
          [...linkPositions(links, actionsRect), ...linkPositions(fieldLinks, fieldLabels)].find(
            (link) => contains(link.rect, event.x, event.y),
          )?.id,
        );
    },
    () =>
      draft.result?.status === "succeeded" ? draft.result.path : selectedText(draft[draft.field]),
  );
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column">
      <Text wrap="truncate">{busy ? "正在导出 · Esc 取消" : "导出 Markdown · Ctrl+S 导出"}</Text>
      <Lines
        rect={info}
        lines={detailLines}
        top={clamp(draft.top, detailLines.length - info.height)}
      />
      <Box height={1}>
        <Box width={fieldLabels.width} flexShrink={0}>
          <Links links={fieldLinks} rect={fieldLabels} selected={draft.field} />
        </Box>
        <Box width={rect.width - fieldLabels.width}>
          <Text wrap="truncate"> Ctrl+N 切换</Text>
        </Box>
      </Box>
      <EditorView
        value={draft[draft.field]}
        columns={fieldRect.width}
        rows={2}
        left={fieldRect.x}
        top={fieldRect.y}
        active={!busy}
        label={draft.field === "filename" ? "导出文件名" : "导出目录"}
      />
      <Text wrap="truncate">
        {draft.result?.status === "succeeded"
          ? "已完成 · 可复制最终路径"
          : busy
            ? "写入中 · 提交后如实报告成功"
            : "同名文件请改名 · 滚轮查看完整路径"}
      </Text>
      <Links links={links} rect={actionsRect} />
    </Box>
  );
}
