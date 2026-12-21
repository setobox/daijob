import type {
  FactDraft,
  ImportDecision,
  ImportReviewView,
  ImportSuggestion,
} from "@daijob/core/schema";
import { useEffect, useRef, useState } from "react";
import { factGroups, groupOf } from "../facts/fact-groups.tsx";

export function useReviewDecisions(view: ImportReviewView, isSaving: boolean) {
  const { suggestions, documents } = view;
  const groups = factGroups
    .map((group) => ({
      ...group,
      items: suggestions.filter((item) => groupOf(item.draft) === group.id),
    }))
    .filter(({ items }) => items.length);
  const rows = groups.flatMap(({ items }) => items);
  const [currentId, setCurrentId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [decisions, setDecisions] = useState(() => new Map<string, ImportDecision>());
  const [editor, setEditor] = useState<{
    id: string;
    draft: FactDraft;
    mergeId?: string;
    choosing?: boolean;
  }>();
  const [acknowledged, setAcknowledged] = useState(false);
  const [hint, setHint] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const active = rows.find(({ id }) => id === currentId) ?? rows[0];
  const source =
    documents.find(({ id }) => id === sourceId) ??
    documents.find(({ id }) => active?.citations[0]?.source.id === id) ??
    documents[0];
  const accepted = rows.filter(({ id }) => decisions.get(id)?.action === "accept").length;
  const rejected = rows.filter(({ id }) => decisions.get(id)?.action === "reject").length;
  const pending = rows.length - accepted - rejected;

  function select(item: ImportSuggestion) {
    setCurrentId(item.id);
    setSourceId(item.citations[0]?.source.id ?? "");
    setHint("");
  }
  function decide(decision: ImportDecision) {
    setDecisions((all) => new Map(all).set(decision.id, decision));
    setHint("");
  }
  function resetDecision(id: string) {
    setDecisions((current) => {
      const next = new Map(current);
      next.delete(id);
      return next;
    });
    setHint("");
  }
  function accept(item: ImportSuggestion) {
    if (decisions.get(item.id)?.action === "accept") return;
    if (item.duplicates.length) {
      setHint("这条记录可能重复。请选择合并、保留两条或拒绝。");
      return;
    }
    decide({ id: item.id, action: "accept" });
  }
  function edit(item: ImportSuggestion) {
    const selected = decisions.get(item.id);
    if (selected?.action === "reject") {
      setHint("请先恢复这条记录，再编辑。");
      return;
    }
    const merge =
      selected?.action === "accept" && item.duplicates.find(({ id }) => id === selected.mergeId);
    setEditor({
      id: item.id,
      draft:
        (selected?.action === "accept" && selected.draft) || (merge && merge.merged) || item.draft,
      ...(merge && { mergeId: merge.id }),
      ...(item.duplicates.length > 0 && !selected && { choosing: true }),
    });
  }
  function chooseEditResolution(mergeId: string | null) {
    if (!editor) return;
    const item = rows.find(({ id }) => id === editor.id);
    if (!item) return;
    const merge = item.duplicates.find(({ id }) => id === mergeId);
    setEditor({
      id: item.id,
      draft: merge?.merged ?? item.draft,
      ...(merge && { mergeId: merge.id }),
    });
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        !active ||
        isSaving ||
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        document.querySelector(
          '[role="dialog"], [role="menu"], [role="listbox"], [role="alertdialog"]',
        )
      )
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [role="combobox"], [contenteditable]:not([contenteditable="false"])',
        )
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "j" || key === "k") {
        event.preventDefault();
        const index = rows.findIndex(({ id }) => id === active?.id);
        const next = rows[Math.max(0, Math.min(rows.length - 1, index + (key === "j" ? 1 : -1)))];
        if (next) {
          select(next);
          const button = list.current?.querySelector<HTMLElement>(
            `[data-import-card="${CSS.escape(next.id)}"] [data-import-select]`,
          );
          button?.focus({ preventScroll: true });
          button?.scrollIntoView?.({ block: "nearest" });
        }
      }
      if (event.repeat) return;
      if (key === "a" || key === "r" || key === "e") {
        event.preventDefault();
        if (key === "a") accept(active);
        if (key === "r") decide({ id: active.id, action: "reject" });
        if (key === "e") edit(active);
      }
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  });

  function acceptAll() {
    const eligible = rows.filter((item) => !item.duplicates.length && !decisions.get(item.id));
    setDecisions((all) => {
      const next = new Map(all);
      for (const { id } of eligible) next.set(id, { id, action: "accept" });
      return next;
    });
    setHint(
      rows.some((item) => item.duplicates.length && !decisions.get(item.id))
        ? "请逐条核对可能重复的记录。"
        : "",
    );
  }

  return {
    groups,
    rows,
    source,
    setSourceId,
    decisions,
    editor,
    setEditor,
    acknowledged,
    setAcknowledged,
    hint,
    list,
    active,
    accepted,
    rejected,
    pending,
    select,
    decide,
    resetDecision,
    edit,
    chooseEditResolution,
    acceptAll,
  };
}
