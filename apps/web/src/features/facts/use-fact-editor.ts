import type { FactDraft, FactEntry, FactLibrary } from "@daijob/core/schema";
import { useEffect, useReducer, useRef } from "react";
import { showUndo } from "../../components/ui/toast.tsx";
import { FactRequestError, readFact, type FactChange } from "./facts-api.ts";
import { useFactMutation } from "./use-fact-mutation.ts";

type Frame = { draft: FactDraft; entry?: FactEntry; empty?: boolean };
type Failure = { message: string; conflict: boolean; retry: () => void };
type Edit = {
  base: FactEntry | null;
  frame: Frame;
  past: Frame[];
  future: Frame[];
  timer?: ReturnType<typeof setTimeout> | undefined;
  composing?: boolean;
  grouping?: boolean;
  ready?: boolean;
  busy?: boolean;
  saved?: boolean;
  failure?: Failure | undefined;
};

function createEdit(draft: FactDraft, entry?: FactEntry): Edit {
  return {
    base: entry ?? null,
    frame: entry ? { draft, entry } : { draft, empty: true },
    past: [],
    future: [],
  };
}

export function useFactEditor(library: FactLibrary | undefined) {
  const edits = useRef(new Map<string, Edit>()).current;
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const { mutate, update } = useFactMutation();
  const load = useRef<AbortController | null>(null);
  const detached = useRef(false);
  const [archiveFailure, redrawArchive] = useReducer(
    (_old: Failure | null, failure: Failure | null) => failure,
    null,
  );

  async function persist(id: string, edit: Edit, change: FactChange, frame?: Frame) {
    edit.busy = true;
    edit.failure = undefined;
    redraw();
    try {
      const saved = await mutate(change);
      edit.base = saved;
      if (frame && !frame.empty) frame.entry = saved;
      edit.saved = true;
      return saved;
    } catch (error) {
      const conflict = error instanceof FactRequestError && error.code === "REVISION_CONFLICT";
      const invalid = error instanceof FactRequestError && error.code === "INVALID_PROFILE_REQUEST";
      edit.failure = {
        conflict,
        message: conflict ? "内容已在别处修改" : invalid ? error.message : "保存失败",
        retry: () => {
          edit.failure = undefined;
          if (frame) void commit(id, edit);
          else void persist(id, edit, change);
        },
      };
      return undefined;
    } finally {
      edit.busy = false;
      if (!detached.current) redraw();
      if (edit.ready && !edit.failure) void commit(id, edit);
    }
  }

  async function commit(id: string, edit: Edit) {
    edit.ready = true;
    if (edit.busy || edit.composing || edit.failure?.conflict) return;
    edit.ready = false;
    edit.grouping = false;
    const { base, frame } = edit;
    if (frame.entry?.fact.revision === base?.fact.revision && frame.entry) {
      redraw();
      return;
    }
    if (frame.empty) {
      if (base?.fact.status === "active")
        await persist(id, edit, { kind: "archive", id, current: base }, frame);
      else redraw();
      return;
    }
    if (frame.entry && base) {
      await persist(id, edit, { kind: "restore", id, current: base, target: frame.entry }, frame);
      return;
    }
    const required = library?.types
      .find((type) => type.type === frame.draft.type)
      ?.fields.find((field) => field.required && !frame.draft.fields[field.key]?.trim());
    if (required && !base) {
      edit.failure = {
        conflict: false,
        message: `请填写${required.label}`,
        retry: () => void commit(id, edit),
      };
      redraw();
      return;
    }
    await persist(id, edit, { kind: "save", id, current: base, draft: frame.draft }, frame);
  }

  function stopTimer(edit: Edit) {
    clearTimeout(edit.timer);
    edit.timer = undefined;
  }

  function schedule(id: string, edit: Edit) {
    stopTimer(edit);
    edit.ready = false;
    if (edit.composing || edit.failure?.conflict) return;
    edit.timer = setTimeout(() => {
      edit.timer = undefined;
      void commit(id, edit);
    }, 600);
  }

  function begin(id: string, draft: FactDraft, entry?: FactEntry) {
    const previous = edits.get(id);
    if (
      !previous ||
      (entry &&
        !previous.grouping &&
        !previous.busy &&
        !previous.timer &&
        !previous.failure &&
        (previous.base?.fact.revision ?? 0) < entry.fact.revision)
    )
      edits.set(id, createEdit(draft, entry));
    redraw();
  }

  function change(id: string, draft: FactDraft) {
    const edit = edits.get(id);
    if (!edit) return;
    if (!edit.grouping) edit.past.push(edit.frame);
    edit.future = [];
    edit.grouping = true;
    edit.saved = false;
    edit.frame = { draft };
    if (!edit.failure?.conflict) edit.failure = undefined;
    schedule(id, edit);
    redraw();
  }

  function composition(id: string, composing: boolean) {
    const edit = edits.get(id);
    if (!edit) return;
    edit.composing = composing;
    if (composing) stopTimer(edit);
    else if (edit.grouping) schedule(id, edit);
  }

  function travel(id: string, redo: boolean) {
    const edit = edits.get(id);
    if (!edit || edit.composing) return;
    const next = (redo ? edit.future : edit.past).pop();
    if (!next) return;
    (redo ? edit.past : edit.future).push(edit.frame);
    stopTimer(edit);
    edit.frame = next;
    edit.grouping = false;
    edit.saved = false;
    if (!edit.failure?.conflict) edit.failure = undefined;
    redraw();
    void commit(id, edit);
  }

  async function latest(id: string) {
    const edit = edits.get(id);
    if (!edit || edit.busy) return;
    load.current?.abort();
    const controller = new AbortController();
    load.current = controller;
    const failure = edit.failure;
    edit.busy = true;
    redraw();
    try {
      const entry = await readFact(id, controller.signal);
      const next = createEdit(entry.draft, entry);
      next.saved = true;
      next.past.push({ draft: edit.frame.draft });
      edits.set(id, next);
      update(id, entry);
      return entry;
    } catch {
      if (!controller.signal.aborted)
        edit.failure = {
          conflict: true,
          message: "未能载入最新内容",
          retry: failure?.retry ?? (() => {}),
        };
      return undefined;
    } finally {
      edit.busy = false;
      if (!detached.current) redraw();
    }
  }

  async function archive(entry: FactEntry, onArchived: () => void) {
    const { id } = entry.fact;
    const edit = edits.get(id) ?? createEdit(entry.draft, entry);
    edits.set(id, edit);
    if (edit.busy || edit.timer || edit.grouping || edit.failure?.conflict) return;
    const current = edit.base ?? entry;
    const saved = await persist(id, edit, { kind: "archive", id, current });
    if (!saved) {
      if (edit.failure) edit.failure.retry = () => void archive(entry, onArchived);
      return;
    }
    edit.frame = { draft: saved.draft, entry: saved };
    onArchived();
    async function undoArchive(archived: FactEntry) {
      redrawArchive(null);
      const restored = await persist(id, edit, {
        kind: "restore",
        id,
        current: archived,
        target: current,
      });
      if (restored) edit.frame = { draft: restored.draft, entry: restored };
      else if (edit.failure)
        redrawArchive({ ...edit.failure, retry: () => void undoArchive(archived) });
      redraw();
    }
    showUndo("已归档事实", () => void undoArchive(saved));
  }

  const cleanup = useRef(() => {});
  useEffect(() => {
    cleanup.current = () => {
      load.current?.abort();
      for (const [id, edit] of edits) {
        if (!edit.timer) continue;
        stopTimer(edit);
        void commit(id, edit);
      }
    };
  });
  useEffect(() => {
    detached.current = false;
    return () => {
      detached.current = true;
      cleanup.current();
    };
  }, []);

  return { edits, begin, change, composition, travel, latest, archive, archiveFailure };
}
