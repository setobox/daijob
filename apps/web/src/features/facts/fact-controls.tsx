import type { FactEntry } from "@daijob/core/schema";
import { Archive, Check, FileText } from "lucide-react";
import type { KeyboardEvent } from "react";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Spinner } from "../../components/ui/spinner.tsx";
import { FactSource } from "./fact-source.tsx";
import type { useFactEditor } from "./use-fact-editor.ts";

type Editor = ReturnType<typeof useFactEditor>;

export function exitsEdit(event: KeyboardEvent) {
  return (
    event.key === "Escape" &&
    !event.nativeEvent.isComposing &&
    event.keyCode !== 229 &&
    !event.defaultPrevented &&
    !document.querySelector('[role="dialog"], [role="listbox"]')
  );
}

export function FactActions({
  entry,
  editor,
  finish,
}: {
  entry: FactEntry;
  editor: Editor;
  finish: () => void;
}) {
  const edit = editor.edits.get(entry.fact.id);
  return (
    <>
      {entry.fact.sources.length > 0 && (
        <FileText aria-hidden className="fact-source-indicator size-3 shrink-0 text-muted" />
      )}
      <div className="fact-actions relative z-10 flex shrink-0 items-center gap-1">
        {entry.fact.sources.length > 0 && <FactSource entry={entry} />}
        <IconButton
          aria-label="归档事实"
          size="icon-sm"
          className="size-7"
          disabled={edit?.busy || !!edit?.timer || edit?.grouping || edit?.failure?.conflict}
          onClick={() => void editor.archive(entry, finish)}
        >
          <Archive className="size-4" aria-hidden />
        </IconButton>
      </div>
    </>
  );
}

export function FactSaveStatus({ busy, saved }: { busy: boolean; saved: boolean }) {
  if (busy)
    return (
      <span
        className="delayed-indicator flex items-center gap-1 text-xs whitespace-nowrap text-muted"
        role="status"
      >
        <Spinner />
        保存中…
      </span>
    );
  if (saved)
    return (
      <span
        className="flex items-center gap-1 text-xs whitespace-nowrap text-success"
        role="status"
      >
        <Check className="size-3.5" aria-hidden />
        已保存
      </span>
    );
  return null;
}

export function FactError({
  id,
  editor,
  finish,
}: {
  id: string;
  editor: Editor;
  finish: () => void;
}) {
  const edit = editor.edits.get(id);
  const failure = edit?.failure;
  if (!failure) return null;
  return (
    <div
      className="relative z-10 mt-2 flex flex-wrap items-center gap-x-2 rounded-control bg-danger-soft px-3 text-sm text-danger"
      role="alert"
    >
      {failure.message}
      <Button
        variant="ghost"
        size="sm"
        className="text-danger"
        disabled={edit.busy}
        onClick={() => {
          if (failure.conflict)
            void editor.latest(id).then((latest) => {
              if (latest?.fact.status === "archived") finish();
            });
          else failure.retry();
        }}
      >
        {failure.conflict ? "载入最新" : "重试"}
      </Button>
    </div>
  );
}
