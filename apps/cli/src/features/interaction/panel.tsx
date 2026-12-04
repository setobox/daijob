import { useEffect, useEffectEvent, useRef } from "react";
import { Box, Text } from "ink";
import { EditorView } from "../../terminal/editor-view.tsx";
import {
  editKey,
  editorView,
  insertText,
  layoutText,
  plainText,
  selectedText,
} from "../../terminal/editor.ts";
import { cursorAt } from "../../terminal/message.ts";
import { useTerminalInput, useClipboardFeedback } from "../../terminal/input.tsx";
import {
  clamp,
  contains,
  fit,
  linkPositions,
  type Rect,
  type Link,
} from "../../terminal/layout.ts";
import { Lines, Links, useColors, type Line } from "../../terminal/surface.tsx";
import {
  answerQuestion,
  updateProgress,
  visitQuestion,
  interactionSummary,
  type Interaction,
  type QuestionProgress,
  type Answer,
} from "@daijob/core";

export function InteractionPanel({
  state,
  rect,
  onChange,
  onClose,
  onDiscuss,
  onConfirm,
  onAbandon,
  errorColor,
  onNavigate,
  finalContents = {},
  importPreviews = {},
  presentation,
  extraActions = [],
  onAction,
}: {
  state: Interaction;
  rect: Rect;
  onChange: (state: Interaction) => void;
  onClose: () => void;
  onDiscuss: (id: string) => void;
  onConfirm: (revision: number) => void;
  onAbandon: () => void;
  errorColor?: string | undefined;
  onNavigate: (direction: -1 | 1) => void;
  finalContents?: Record<string, string>;
  importPreviews?: Record<string, { before: string; after: string }>;
  presentation?:
    | { title: string; confirm: string; completed: string; blocked?: string }
    | undefined;
  extraActions?: Link[];
  onAction?: (id: string) => void;
}) {
  const dragging = useRef(false);
  const colors = useColors();
  const clipboardFeedback = useClipboardFeedback();
  const question = state.plan.questions[state.index];
  const progress = question ? state.progress[question.id] : undefined;
  const summary = interactionSummary(state);
  const body: Rect = { ...rect, y: rect.y + 2, height: Math.max(1, rect.height - 5) };
  const actionRect = { ...rect, y: rect.y + rect.height - 3, height: 1 };
  const secondaryRect = { ...actionRect, y: actionRect.y + 1 };
  const navRect = { ...rect, y: rect.y + 1, height: 1 };
  const editing = Boolean(progress?.editing && state.status === "pending");
  const sourceOpen = Boolean(progress?.sourceOpen);
  const readonly = state.status !== "pending";
  const demo = state.plan.id === "local-panel-demo";
  const purpose = state.plan.id.startsWith("image-purpose/");
  const controls: Link[] = [];
  const lines: Line[] = [];
  const add = (text: string, action?: string) => {
    layoutText(plainText(text), body.width - 2).lines.forEach((text, i) =>
      lines.push({ text, ...(action && i === 0 ? { action } : {}) }),
    );
  };
  const control = question ? (progress?.control ?? 0) : state.summaryControl;
  function addControl(id: string, label: string, description?: string) {
    controls.push({ id, label });
    add(label, id);
    if (description) add(`  ${description}`);
  }
  if (state.abandoning) {
    add("放弃整份计划？已选答案不会写入资料，放弃后只能只读回看。");
  } else if (!question || readonly) {
    add(
      `更新对象：${state.plan.target.label}\n影响范围：${state.plan.target.scope}\n保留 ${summary.retained} 项修改 · 排除 ${summary.excluded} 项 · 待核对 ${summary.pending} 项`,
    );
    if (state.removed.length) add(`新版移除：${state.removed.join("、")}`);
    for (const [i, item] of summary.items.entries()) {
      addControl(`visit:${i}`, `${item.pending ? "?" : item.excluded ? "−" : "✓"} ${item.title}`);
      add(`最终内容：${finalContents[item.id] ?? item.text}`);
    }
  } else if (sourceOpen && question.kind === "change") {
    add(`来源：${question.source.label}\n原文片段：${question.source.quote}`);
  } else if (!editing) {
    add(
      `${question.title}${progress?.changed ? " · 内容变化，待核对" : ""}\n${question.description}`,
    );
    if (question.kind === "single" || question.kind === "multiple") {
      for (const option of question.options) {
        const chosen =
          progress?.answer?.kind === "choice" && progress.answer.ids.includes(option.id);
        addControl(
          `option:${option.id}`,
          `${chosen ? "✓" : "○"} ${option.label}`,
          option.description,
        );
      }
      if (!question.id.startsWith("import-decision/"))
        addControl("custom", question.kind === "single" ? "自己填写…" : "补充说明…");
      if (question.kind === "multiple") addControl("done", "完成本题");
    } else if (question.kind === "change") {
      add(
        `原文：${importPreviews[question.id]?.before ?? question.before}\n建议：${importPreviews[question.id]?.after ?? question.after}\n理由：${question.reason}\n来源：${question.source.label}`,
      );
      addControl("accept", "接受建议");
      addControl("edit", "编辑建议内容");
      addControl(
        "exclude",
        state.plan.target.kind === "job" ? "删除这条要求（排除）" : "保留原内容（排除）",
      );
      addControl("source", "查看来源片段");
    } else {
      add(`已记录：${progress?.answer?.kind === "text" ? progress.answer.text : "未回答"}`);
      addControl("custom", "编辑回答");
    }
  }
  const currentControl = controls[control]?.id;
  const maxTop = Math.max(0, lines.length - body.height);
  const requestedTop =
    question && !readonly
      ? sourceOpen
        ? (progress?.sourceTop ?? 0)
        : (progress?.top ?? 0)
      : state.summaryTop;
  const top = clamp(requestedTop, maxTop);
  const nav: Link[] = readonly
    ? [{ id: "summary", label: "提交结果" }]
    : rect.width < 80
      ? [
          { id: "previous", label: "‹" },
          {
            id: "current",
            label: question
              ? `${state.index + 1}/${state.plan.questions.length}${progress?.answer ? "✓" : "?"}`
              : "汇总",
          },
          { id: "next", label: "›" },
          { id: "summary", label: "提交" },
        ]
      : [
          { id: "previous", label: "‹ 上题" },
          ...state.plan.questions
            .slice(Math.max(0, state.index - 1), Math.max(0, state.index - 1) + 3)
            .map((item) => ({
              id: `visit:${state.plan.questions.indexOf(item)}`,
              label: `${state.plan.questions.indexOf(item) + 1}.${fit(item.title, 12)}${state.progress[item.id]?.answer ? "✓" : "?"}`,
            })),
          { id: "next", label: "下题 ›" },
          { id: "summary", label: "提交" },
        ];
  const actions: Link[] = state.abandoning
    ? [
        { id: "abandon-confirm", label: "确认放弃" },
        { id: "abandon-back", label: "返回计划" },
      ]
    : readonly
      ? [{ id: "close", label: "返回页面" }]
      : sourceOpen
        ? [{ id: "source-back", label: "返回原题" }]
        : !question
          ? [
              {
                id: presentation?.blocked ? "blocked" : "confirm",
                label:
                  presentation?.blocked ??
                  presentation?.confirm ??
                  (purpose
                    ? "确认用途并识别"
                    : demo
                      ? "确认模拟"
                      : state.plan.target.kind === "job"
                        ? "确认并保存岗位要求"
                        : state.plan.target.kind === "profile"
                          ? "确认并更新个人资料"
                          : "保存审阅进度"),
              },
              { id: "previous", label: "返回修改" },
            ]
          : editing
            ? [
                { id: "save-text", label: "记录回答" },
                { id: "edit-back", label: "返回" },
                { id: "discuss", label: "讨论" },
              ]
            : [
                { id: "discuss", label: "讨论" },
                { id: "close", label: "返回" },
                { id: "summary", label: "汇总" },
              ];
  function patch(change: Partial<QuestionProgress>) {
    if (question) onChange(updateProgress(state, question.id, change));
  }
  function scroll(next: number) {
    if (question && !readonly)
      patch(sourceOpen ? { sourceTop: clamp(next, maxTop) } : { top: clamp(next, maxTop) });
    else onChange({ ...state, summaryTop: clamp(next, maxTop) });
  }
  const reveal = useEffectEvent(() => {
    if (editing || sourceOpen || control < 0) return;
    const row = lines.findIndex((line) => line.action === currentControl);
    if (row >= 0 && (row < top || row >= top + body.height))
      scroll(row < top ? row : row - body.height + 1);
  });
  useEffect(() => {
    reveal();
  }, [state.index, control, editing, rect.width, rect.height]);
  function answer(value: Answer, advance = true) {
    if (!question) return;
    const next = answerQuestion(state, question.id, value);
    onChange(advance && !next.error ? visitQuestion(next, state.index + 1) : next);
  }
  if (!readonly && !state.abandoning) actions.push(...extraActions);
  function activate(id: string | undefined) {
    if (!id) return;
    if (extraActions.some((action) => action.id === id)) {
      onAction?.(id);
      return;
    }
    if (id === "close") {
      onClose();
      return;
    }
    if (id === "abandon-back") {
      onChange({ ...state, abandoning: false });
      return;
    }
    if (id === "abandon-confirm") {
      onAbandon();
      return;
    }
    if (id === "abandon") {
      onChange({ ...state, abandoning: true });
      return;
    }
    if (id === "summary") {
      onChange(visitQuestion(state, state.plan.questions.length));
      return;
    }
    if (id === "previous" || id === "next") {
      onChange(visitQuestion(state, state.index + (id === "previous" ? -1 : 1)));
      return;
    }
    if (id.startsWith("visit:")) {
      onChange(visitQuestion(state, Number(id.slice(6))));
      return;
    }
    if (id === "confirm") {
      onConfirm(state.summaryRevision);
      return;
    }
    if (!question || !progress || readonly) return;
    if (id === "discuss") {
      onDiscuss(question.id);
      return;
    }
    if (id === "source") {
      patch({ sourceOpen: true });
      return;
    }
    if (id === "source-back") {
      patch({ sourceOpen: false });
      return;
    }
    if (id === "custom" || id === "edit") {
      patch({ editing: true, control: -1 });
      return;
    }
    if (id === "edit-back") {
      patch({ editing: false, control: 0 });
      return;
    }
    if (id === "save-text") {
      const text = progress.editor.text;
      if (question.kind === "change") answer({ kind: "change", decision: "edit", text });
      else if (question.kind === "multiple")
        answer(
          {
            kind: "choice",
            ids: progress.answer?.kind === "choice" ? progress.answer.ids : [],
            supplement: text,
          },
          false,
        );
      else answer({ kind: "text", text });
      return;
    }
    if (id === "accept" && question.kind === "change") {
      answer({ kind: "change", decision: "accept", text: question.after });
      return;
    }
    if (id === "exclude" && question.kind === "change") {
      answer({ kind: "change", decision: "exclude", text: question.before });
      return;
    }
    if (id === "done") {
      if (progress.answer) answer(progress.answer);
      else onChange({ ...state, error: "请先选择选项或填写补充说明" });
      return;
    }
    if (id.startsWith("option:") && (question.kind === "single" || question.kind === "multiple")) {
      const option = id.slice(7);
      const previous =
        progress.answer?.kind === "choice"
          ? progress.answer
          : { kind: "choice" as const, ids: [], supplement: "" };
      const ids =
        question.kind === "single"
          ? [option]
          : previous.ids.includes(option)
            ? previous.ids.filter((id) => id !== option)
            : [...previous.ids, option];
      // An empty multi-selection is unfinished and may be edited again.
      if (question.kind === "multiple")
        patch({ answer: { kind: "choice", ids, supplement: previous.supplement }, changed: false });
      else answer({ kind: "choice", ids, supplement: "" });
    }
  }
  useTerminalInput(
    (text, key) => {
      if (key.tab) {
        onNavigate(key.shift ? -1 : 1);
        return;
      }
      if (key.escape) {
        if (state.abandoning) activate("abandon-back");
        else if (sourceOpen) activate("source-back");
        else if (editing) activate("edit-back");
        else onClose();
        return;
      }
      if (state.abandoning || readonly) {
        if (key.leftArrow || key.rightArrow)
          onChange({ ...state, summaryControl: (state.summaryControl + 1) % actions.length });
        else if (key.return) activate(actions[clamp(state.summaryControl, actions.length - 1)]?.id);
        else if (key.upArrow || key.downArrow) scroll(top + (key.upArrow ? -1 : 1));
        return;
      }
      if (editing && progress) {
        if (control >= 0) {
          if (key.return) activate(actions[control]?.id);
          else if (key.leftArrow || key.rightArrow)
            patch({ control: clamp(control + (key.leftArrow ? -1 : 1), actions.length - 1) });
          return;
        }
        if (key.return && !key.shift && !key.ctrl && !key.meta) activate("save-text");
        else
          patch({
            editorTop: null,
            editor:
              key.ctrl && text === "j"
                ? insertText(progress.editor, "\n")
                : editKey(progress.editor, text, key),
          });
        return;
      }
      if (key.leftArrow || key.rightArrow) {
        activate(key.leftArrow ? "previous" : "next");
        return;
      }
      if (key.ctrl && text === "s") {
        activate("summary");
        return;
      }
      if (sourceOpen) {
        if (key.upArrow || key.downArrow) scroll(top + (key.upArrow ? -1 : 1));
        return;
      }
      if (key.upArrow || key.downArrow) {
        const total = controls.length + actions.length + (!question ? 1 : 0);
        const next = (control + (key.upArrow || key.shift ? total - 1 : 1)) % total;
        if (question) patch({ control: next });
        else onChange({ ...state, summaryControl: next });
      } else if (key.pageUp || key.pageDown)
        scroll(top + (key.pageUp ? -body.height : body.height));
      else if (key.return)
        activate(
          control < controls.length
            ? controls[control]?.id
            : (actions[control - controls.length]?.id ?? (!question ? "abandon" : undefined)),
        );
    },
    (text) => {
      if (editing && progress && control < 0)
        patch({ editor: insertText(progress.editor, text), editorTop: null });
    },
    true,
    (event) => {
      if (event.kind === "up") {
        dragging.current = false;
        return;
      }
      if (event.kind === "move" || event.kind === "right-click") return;
      if (event.kind === "drag") {
        if (dragging.current && editing && progress) {
          const view = editorView(
            progress.editor,
            body.width,
            body.height - 1,
            progress.editorTop ?? undefined,
          );
          patch({
            editor: {
              ...progress.editor,
              anchor: progress.editor.anchor ?? progress.editor.cursor,
              cursor: cursorAt(
                progress.editor,
                body.width,
                event.x - body.x,
                event.y - body.y - 1 + view.top,
              ),
            },
          });
        }
        return;
      }
      if (event.kind === "click") dragging.current = false;
      if (!contains(rect, event.x, event.y)) return;
      if (event.kind === "wheel") {
        if (contains(body, event.x, event.y)) {
          if (editing && progress) {
            const view = editorView(
              progress.editor,
              body.width,
              Math.max(1, body.height - 1),
              progress.editorTop ?? undefined,
            );
            patch({ editorTop: clamp(view.top + event.direction * 3, view.maxTop) });
          } else scroll(top + event.direction * 3);
        }
        return;
      }
      const navItem = linkPositions(nav, navRect).find((item) =>
        contains(item.rect, event.x, event.y),
      );
      if (navItem && !state.abandoning && !readonly) {
        activate(navItem.id);
        return;
      }
      const item = linkPositions(actions, actionRect).find((item) =>
        contains(item.rect, event.x, event.y),
      );
      if (item) {
        activate(item.id);
        return;
      }
      if (!question && !readonly && contains(secondaryRect, event.x, event.y)) {
        activate("abandon");
        return;
      }
      if (contains(body, event.x, event.y)) {
        if (editing && progress) {
          const width = body.width;
          const height = body.height - 1;
          const layout = layoutText(progress.editor.text, width - 1);
          const cursor = layout.positions[progress.editor.cursor] ?? { x: 0, y: 0 };
          const editorTop = progress.editorTop ?? Math.max(0, cursor.y - height + 1);
          const selectedCursor = cursorAt(
            progress.editor,
            width,
            event.x - body.x,
            event.y - body.y - 1 + editorTop,
          );
          dragging.current = true;
          patch({
            control: -1,
            editor: {
              ...progress.editor,
              cursor: selectedCursor,
              anchor: selectedCursor,
            },
          });
        } else activate(lines[top + event.y - body.y]?.action);
      }
    },
    () => (editing && progress ? selectedText(progress.editor) : ""),
  );
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column">
      <Text wrap="truncate" {...(colors.muted ? { color: colors.muted } : {})}>
        {fit(
          presentation
            ? `${presentation.title} v${state.plan.revision} · ${state.status === "completed" ? presentation.completed : state.status === "abandoned" ? "已放弃" : "选择尚未提交"}`
            : state.status === "completed" && !demo && !purpose
              ? state.plan.target.kind === "job"
                ? `已完成 · 岗位要求已确认 · 计划 v${state.plan.revision}`
                : `已完成 · 更新 ${summary.retained} 项个人资料 · 计划 v${state.plan.revision}`
              : `${purpose ? "图片用途" : demo ? "本地测试面板" : state.plan.target.kind === "job" ? "岗位要求核对" : "资料修改计划"} v${state.plan.revision} · ${state.status === "completed" ? "已完成（未写业务数据）" : state.status === "abandoned" ? "已放弃" : "选择尚未提交"}`,
          rect.width,
        )}
      </Text>
      <Links links={nav} rect={navRect} selected={question ? `visit:${state.index}` : "summary"} />
      {editing && progress && !state.abandoning ? (
        <Box height={body.height} flexDirection="column">
          <Text wrap="truncate" {...(colors.muted ? { color: colors.muted } : {})}>
            {fit(`${question?.title} · 记录本题`, body.width)}
          </Text>
          <EditorView
            value={progress.editor}
            columns={body.width}
            rows={Math.max(1, body.height - 1)}
            left={body.x}
            top={body.y + 1}
            active={control < 0}
            {...(progress.editorTop === null ? {} : { viewportTop: progress.editorTop })}
          />
        </Box>
      ) : (
        <Lines
          lines={lines.map((line) => ({
            ...line,
            selected: Boolean(line.action && line.action === currentControl),
          }))}
          rect={body}
          top={top}
        />
      )}
      <Links
        links={actions}
        rect={actionRect}
        selected={
          state.abandoning || readonly
            ? (actions[clamp(state.summaryControl, actions.length - 1)]?.id ?? "")
            : editing
              ? (actions[control]?.id ?? "")
              : (actions[control - controls.length]?.id ?? "")
        }
      />
      {!question && !readonly ? (
        <Links
          links={[{ id: "abandon", label: "放弃本次计划（独立操作）" }]}
          rect={secondaryRect}
        />
      ) : (
        <Text wrap="truncate" {...(colors.muted ? { color: colors.muted } : {})}>
          {fit(
            !question && !readonly
              ? "放弃本次计划（独立操作）"
              : readonly
                ? "只读回看 · ↑↓ 滚动 · Esc 返回"
                : editing
                  ? "Enter 记录 · Ctrl+J 换行 · Esc 返回"
                  : "←→ 切题 · ↑↓ 控件 · Tab 切页",
            rect.width,
          )}
        </Text>
      )}
      <Text
        wrap="truncate"
        {...((state.error ? errorColor : colors.muted)
          ? { color: state.error ? errorColor! : colors.muted! }
          : {})}
      >
        {fit(
          clipboardFeedback ||
            state.error ||
            (readonly
              ? "计划已处理 · Esc 返回页面"
              : demo
                ? "Esc 暂离保留进度 · 本地模拟不写资料"
                : "Esc 暂离保留进度 · 选择不写入事实"),
          rect.width,
        )}
      </Text>
    </Box>
  );
}
