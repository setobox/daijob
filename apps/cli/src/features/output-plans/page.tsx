import { Box, Text } from "ink";
import { useState, useImperativeHandle, type Ref, type Dispatch, type SetStateAction } from "react";
import type { ProfileStore } from "../profile/store.ts";
import type { Job } from "../jobs/contracts.ts";
import { materialOptions, materialHeading, attribution, type Resume } from "./resume.ts";
import {
  editor,
  editKey,
  insertText,
  layoutText,
  plainText,
  selectedText,
  type Editor,
} from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput } from "../../terminal/input.tsx";
import { clamp, contains, linkPositions, type Rect } from "../../terminal/layout.ts";
import { Lines, Links, type Line } from "../../terminal/surface.tsx";
import type { MouseEvent } from "../../terminal/mouse.ts";
import { InteractionPanel } from "../interaction/panel.tsx";
import { abandonInteraction } from "../interaction/plan.ts";
import { operationPreview } from "./application.ts";
import { finalResumeText } from "./confirmation.ts";
import { ResumeExportPage, newExportDraft, type ExportDraft } from "./export-page.tsx";
export type ResumeView = {
  id: string | null;
  entryId: string | null;
  mode:
    | "list"
    | "arrange"
    | "pick"
    | "edit"
    | "sources"
    | "apply"
    | "confirm"
    | "preview"
    | "export";
  index: number;
  top: number;
  draft: Editor;
  draftEntryId: string | null;
  draftRevision: number | null;
  markdown: boolean;
  positions: Record<string, { index: number; top: number }>;
  export: ExportDraft | null;
};
export const newResumeView = (): ResumeView => ({
  id: null,
  entryId: null,
  mode: "list",
  index: 0,
  top: 0,
  draft: editor(),
  draftEntryId: null,
  draftRevision: null,
  markdown: false,
  positions: {},
  export: null,
});
export type ResumePageHandle = { onMouse: (event: MouseEvent) => void };
export function ResumePage({
  ref,
  active,
  onFocus,
  store,
  job,
  view,
  onChange,
  rect,
  onNavigate,
  onOutsideMouse,
  onCommands,
  onBack,
  onDiscuss,
}: {
  ref?: Ref<ResumePageHandle>;
  active: boolean;
  onFocus: () => void;
  store: ProfileStore;
  job: Job | undefined;
  view: ResumeView;
  onChange: Dispatch<SetStateAction<ResumeView>>;
  rect: Rect;
  onNavigate: (direction: -1 | 1) => void;
  onOutsideMouse: (event: MouseEvent) => void;
  onCommands: () => void;
  onBack: () => void;
  onDiscuss: (resume: Resume, questionId: string) => void;
}) {
  const [notice, setNotice] = useState("");
  const resume = view.id ? store.getResume(view.id) : undefined;
  const body = { ...rect, y: rect.y + 1, height: Math.max(1, rect.height - 2) };
  const lines: Line[] = [];
  const add = (text: string, action?: string, emphasis = false) => {
    layoutText(plainText(text), Math.max(1, body.width - 2)).lines.forEach((line, i) =>
      lines.push({ text: line, emphasis, ...(action && i === 0 ? { action } : {}) }),
    );
  };
  const update = (change: Partial<ResumeView>) => onChange({ ...view, ...change });
  const changeMode = (mode: ResumeView["mode"], change: Partial<ResumeView> = {}) => {
    const positions = {
      ...view.positions,
      [`${view.id}/${view.mode}`]: { index: view.index, top: view.top },
    };
    const saved = positions[`${view.id}/${mode}`] ?? { index: 0, top: 0 };
    update({ mode, ...saved, positions, ...change });
  };
  const open = (value: Resume) => {
    setNotice("");
    update({
      id: value.id,
      mode: "arrange",
      index: 0,
      top: 0,
      export: view.id === value.id ? view.export : null,
    });
  };
  const entry = resume?.plan.entries.find((e) => e.id === view.entryId);
  if (view.mode === "list" || !resume) {
    add("简历列表 · 无需模型");
    add("新建通用方案", "new-general");
    if (job) add(`按岗位定制：${job.name}`, "new-job");
    else add("按岗位定制：先从岗位页选择岗位");
    for (const item of store.listResumes())
      add(
        `${item.title} · ${item.plan.state.status === "confirmed" ? "已确认" : item.plan.state.status === "expired" ? "需重新核对" : "草稿"}`,
        `open:${item.id}`,
      );
    add("返回对话", "back");
  } else if (view.mode === "preview") {
    const markdown = finalResumeText(resume);
    for (const line of markdown.split("\n")) {
      if (!view.markdown && (line === "# 简历" || (!line && body.height < 8))) continue;
      add(
        view.markdown ? line : line.replace(/^#{1,3} /, "").replace(/\\([\\`*_[\]<>!#|])/g, "$1"),
        undefined,
        /^#{1,3} /.test(line),
      );
    }
  } else if (view.mode === "pick") {
    add("从已确认资料选材 · 点击条目后立即保存草稿");
    for (const fact of store.listFacts().filter((f) => f.status === "active")) {
      for (const option of materialOptions(fact)) {
        const used = resume.materials.some((m) => m.fact.id === fact.id && m.part === option.part);
        add(
          `${used ? "已选入 · " : ""}${materialHeading({ entryId: "preview", part: option.part, fact })} · ${option.label}：${option.text}`,
          used ? undefined : `add:${fact.id}:${option.part}`,
        );
      }
    }
    add("返回编排", "arrange");
  } else if (view.mode === "sources") {
    for (const m of resume.materials.filter((m) => m.entryId === view.entryId)) {
      add(`${materialHeading(m)} · 资料修订 ${m.fact.revision}`);
      for (const source of m.fact.sources)
        add(
          `来源 ${source.source.id} · 修订 ${source.source.revision} · ${source.start}–${source.end}\n${source.quote}`,
        );
    }
    add("返回编排", "arrange");
  } else if (view.mode !== "edit") {
    add(
      `${resume.title} · 第 ${resume.plan.revision} 次保存 · ${resume.plan.state.status === "confirmed" ? "已确认" : resume.plan.state.status === "expired" ? "依据变化，需重新核对" : "草稿"}`,
    );
    for (const e of resume.plan.entries) {
      const m = resume.materials.find((m) => m.entryId === e.id)!;
      add(
        `${e.id === view.entryId ? "当前 · " : ""}${materialHeading(m)}${e.locked ? " · 已锁定" : ""}`,
        `select:${e.id}`,
      );
      add(`${attribution(m)}${attribution(m) ? "：" : ""}${e.text}`);
    }
    if (!resume.plan.entries.length) add("尚未选材");
    add("添加条目", "pick");
    if (entry) {
      add("上移", "up");
      add("下移", "down");
      add(entry.locked ? "解锁" : "锁定", "lock");
      add("编辑表述", "edit");
      add("移除条目", "remove");
      add("查看来源", "sources");
    }
    add("预览正文", "preview");
    if (resume.plan.state.status === "confirmed") add("导出 Markdown", "export");
    add("保存草稿", "save");
    if (resume.plan.entries.length) add("核对全部最终正文", "confirm");
    if (resume.plan.state.status === "expired") add("重新核对并刷新依据", "recheck");
    if (resume.plan.workspace.kind === "job")
      add(
        resume.application?.panel.status === "pending" ? "继续应用建议审阅" : "审阅待提交岗位建议",
        "apply",
      );
    if (resume.undo) add("撤销这份简历的建议应用", "undo");
    add("返回简历列表", "list");
  }
  function back() {
    if (view.mode === "list") onBack();
    else changeMode(view.mode === "arrange" ? "list" : "arrange");
  }
  function action(id?: string) {
    try {
      setNotice("");
      if (id === "back") {
        back();
        return;
      }
      if (id === "new-general" || id === "new-job") {
        open(
          store.createResume(
            id === "new-job" ? `${job!.name} · 简历` : "通用简历",
            id === "new-job" ? { kind: "job", jobId: job!.id } : { kind: "general" },
          ),
        );
        return;
      }
      if (id?.startsWith("open:")) {
        const value = store.getResume(id.slice(5));
        if (value) open(value);
        return;
      }
      if (!resume) return;
      if (id === "export") {
        store.withConfirmedResume(resume.id, resume.revision, () => "");
        changeMode("export", { export: view.export ?? newExportDraft(resume.title) });
        return;
      }
      if (id === "confirm") {
        store.prepareResumeConfirmation(resume.id, resume.revision);
        changeMode("confirm");
        return;
      }
      if (id === "recheck") {
        store.recheckResume(resume.id, resume.revision);
        update({ index: 0, top: 0 });
        setNotice("依据已刷新，请核对全部最终正文后确认");
        return;
      }
      if (id === "apply") {
        store.prepareResumeApplication(resume.id, resume.revision);
        changeMode("apply");
        return;
      }
      if (id === "undo") {
        store.undoResumeApplication(resume.id, resume.revision);
        update({ index: 0, top: 0 });
        setNotice("已撤销当前简历的建议应用");
        return;
      }
      if (id?.startsWith("select:")) {
        update({ entryId: id.slice(7) });
        return;
      }
      if (id?.startsWith("add:")) {
        const [, factId, part] = id.split(":");
        const saved = store.editResume(resume.id, resume.revision, {
          kind: "add",
          fact: store.getFact(factId!)!,
          part: part!,
        });
        update({ entryId: saved.plan.entries.at(-1)!.id });
        setNotice("已选入 · 草稿已保存");
        return;
      }
      if (id === "edit" && entry) {
        update({
          mode: "edit",
          draft: view.draftEntryId === entry.id ? view.draft : editor(entry.text),
          draftEntryId: entry.id,
          draftRevision: view.draftEntryId === entry.id ? view.draftRevision : resume.revision,
        });
        return;
      }
      if (id === "save-edit" && entry) {
        store.editResume(resume.id, view.draftRevision ?? resume.revision, {
          kind: "text",
          entryId: entry.id,
          text: view.draft.text,
        });
        update({ mode: "arrange", draftEntryId: null, draftRevision: null });
        setNotice("表述已保存 · 只更新这份简历");
        return;
      }
      if ((id === "up" || id === "down" || id === "remove" || id === "lock") && entry) {
        const saved = store.editResume(
          resume.id,
          resume.revision,
          id === "up" || id === "down"
            ? { kind: "move", entryId: entry.id, direction: id === "up" ? -1 : 1 }
            : { kind: id, entryId: entry.id },
        );
        update({
          entryId:
            saved.plan.entries.find((e) => e.id === entry.id)?.id ??
            saved.plan.entries[0]?.id ??
            null,
        });
        return;
      }
      if (
        id === "pick" ||
        id === "list" ||
        id === "arrange" ||
        id === "sources" ||
        id === "preview"
      )
        changeMode(id);
      if (id === "markdown") update({ markdown: !view.markdown });
      if (id === "save") setNotice("草稿已保存 · 尚未确认最终正文");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "操作失败，输入已保留");
    }
  }
  function locate(index: number) {
    const next = clamp(index, lines.length - 1);
    update({
      index: next,
      top: clamp(
        next < view.top ? next : next >= view.top + body.height ? next - body.height + 1 : view.top,
        lines.length - body.height,
      ),
    });
  }
  useTerminalInput(
    (text, key) => {
      if (key.tab) onNavigate(key.shift ? -1 : 1);
      else if (key.ctrl && text === "p") onCommands();
      else if (key.escape) back();
      else if (view.mode === "preview" && key.ctrl && text === "o") action("markdown");
      else if (view.mode === "preview" && key.ctrl && text === "s") action("confirm");
      else if (view.mode === "preview" && key.ctrl && text === "e") action("export");
      else if (key.home || key.end) locate(key.home ? 0 : lines.length - 1);
      else if (view.mode === "edit") {
        if (key.ctrl && text === "s") action("save-edit");
        else update({ draft: editKey(view.draft, text, key) });
      } else if (key.upArrow || key.downArrow || key.pageUp || key.pageDown)
        locate(
          view.index +
            (key.upArrow ? -1 : key.downArrow ? 1 : key.pageUp ? -body.height : body.height),
        );
      else if (key.return) action(lines[view.index]?.action);
    },
    (text) => {
      if (view.mode === "edit") update({ draft: insertText(view.draft, text) });
    },
    active && view.mode !== "apply" && view.mode !== "confirm" && view.mode !== "export",
    onMouse,
    () => (view.mode === "edit" ? selectedText(view.draft) : ""),
  );
  const previewLinks = [
    {
      id: "arrange",
      label: rect.width < 30 && resume?.plan.state.status === "confirmed" ? "编排" : "返回编排",
    },
    { id: "markdown", label: view.markdown ? "正文" : "原文" },
    { id: "confirm", label: "确认" },
    ...(resume?.plan.state.status === "confirmed" ? [{ id: "export", label: "导出" }] : []),
  ];
  const footer = { ...rect, y: rect.y + rect.height - 1, height: 1 };
  function onMouse(event: MouseEvent) {
    if (!contains(rect, event.x, event.y)) {
      onOutsideMouse(event);
      return;
    }
    if (event.kind === "click") onFocus();
    if (view.mode === "preview" && event.kind === "click" && contains(footer, event.x, event.y)) {
      action(
        linkPositions(previewLinks, footer).find((link) => contains(link.rect, event.x, event.y))
          ?.id,
      );
      return;
    }
    if (event.kind === "wheel")
      update({ top: clamp(view.top + event.direction * 3, lines.length - body.height) });
    else if (event.kind === "click" && view.mode !== "edit") {
      const index = clamp(view.top, lines.length - body.height) + event.y - body.y;
      locate(index);
      action(lines[index]?.action);
    }
  }
  useImperativeHandle(ref, () => ({ onMouse }));
  if (view.mode === "export" && resume && view.export)
    return (
      <ResumeExportPage
        store={store}
        resume={resume}
        draft={view.export}
        rect={rect}
        onChange={onChange}
        onBack={() => changeMode("preview")}
        onNavigate={onNavigate}
        onOutsideMouse={onOutsideMouse}
        onCommands={onCommands}
      />
    );
  if (view.mode === "confirm" && resume?.confirmation) {
    const confirmation = resume.confirmation;
    const handle = (operation: () => void) => {
      try {
        operation();
        setNotice("");
        onChange({ ...view });
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "确认失败，进度保留");
      }
    };
    return (
      <InteractionPanel
        state={{ ...confirmation.panel, error: notice || confirmation.panel.error }}
        rect={rect}
        onChange={(panel) =>
          handle(() => {
            store.saveResumeConfirmation(resume.id, resume.revision, panel);
          })
        }
        onClose={() => changeMode("arrange")}
        onNavigate={onNavigate}
        onDiscuss={() =>
          setNotice("确认页核对全部正文；要改写请返回编排，岗位建议可在应用面板讨论")
        }
        onConfirm={() =>
          handle(() => {
            store.confirmResume(resume.id, resume.revision, confirmation.id);
          })
        }
        onAbandon={() =>
          handle(() => {
            store.saveResumeConfirmation(
              resume.id,
              resume.revision,
              abandonInteraction(confirmation.panel),
            );
          })
        }
        finalContents={{ "final-body": finalResumeText(resume) }}
        presentation={{
          title: "最终正文核对",
          confirm: "确认并更新这份简历",
          completed: "全部最终正文已确认 · 只更新这份简历",
        }}
      />
    );
  }
  if (view.mode === "apply" && resume?.application) {
    const application = resume.application;
    const handle = (operation: () => void) => {
      try {
        operation();
        setNotice("");
        onChange({ ...view });
      } catch (e) {
        setNotice(e instanceof Error ? e.message : "保存失败，进度保留");
      }
    };
    return (
      <InteractionPanel
        state={{ ...application.panel, error: notice || application.panel.error }}
        rect={rect}
        finalContents={Object.fromEntries(
          application.review.items.map((item) => {
            const answer = application.panel.progress[item.id]?.answer;
            return [
              item.id,
              answer?.kind === "change" && answer.decision !== "exclude"
                ? operationPreview(
                    resume,
                    application.review,
                    { ...item, after: answer.text },
                    application.panel,
                  )
                : "不修改",
            ];
          }),
        )}
        onChange={(panel) =>
          handle(() => {
            store.saveResumeApplication(resume.id, resume.revision, panel);
          })
        }
        onClose={() => changeMode("arrange")}
        onNavigate={onNavigate}
        onDiscuss={(id) => onDiscuss(resume, id)}
        onConfirm={() =>
          handle(() => {
            store.applyResumeApplication(resume.id, resume.revision, application.id);
          })
        }
        onAbandon={() =>
          handle(() => {
            store.saveResumeApplication(
              resume.id,
              resume.revision,
              abandonInteraction(application.panel),
            );
          })
        }
        presentation={{
          title: "建议应用 · 只更新这份简历",
          confirm: "确认并更新这份简历",
          completed: "应用审阅已完成 · 返回编排继续核对最终正文",
        }}
      />
    );
  }
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column">
      <Text wrap="truncate">
        {notice ||
          (view.mode === "preview" && resume
            ? `${resume.plan.state.status === "confirmed" ? "已确认" : resume.plan.state.status === "expired" ? "需重新核对" : "尚未确认"} · ${resume.title} · Ctrl+O 切换 · Ctrl+S 确认`
            : view.mode === "edit"
              ? "简历表述 · Ctrl+S 保存 · Esc 暂离保留草稿"
              : "简历 · ↑↓ 选择 · Enter 操作 · Esc 返回")}
      </Text>
      {view.mode === "edit" ? (
        <EditorView
          value={view.draft}
          columns={body.width}
          rows={body.height}
          left={body.x}
          top={body.y}
          label="简历表述"
          active
        />
      ) : (
        <Lines
          lines={lines.map((line, i) => ({
            ...line,
            selected: view.mode !== "preview" && i === view.index,
          }))}
          rect={body}
          top={clamp(view.top, lines.length - body.height)}
        />
      )}
      {view.mode === "preview" ? (
        <Links links={previewLinks} rect={footer} />
      ) : (
        <Text wrap="truncate">
          {view.mode === "edit"
            ? "Ctrl+S 保存表述 · Esc 返回"
            : "只更新当前简历 · 原有事实与来源保留"}
        </Text>
      )}
    </Box>
  );
}
