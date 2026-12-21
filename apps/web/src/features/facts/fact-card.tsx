import type { FactLibrary } from "@daijob/core/schema";
import { useEffect, useRef } from "react";
import { Button } from "../../components/ui/button.tsx";
import { exitsEdit, FactActions, FactError, FactSaveStatus } from "./fact-controls.tsx";
import { FactFields } from "./fact-fields.tsx";
import type { FactRow } from "./fact-groups.tsx";
import { FactPeriod, FactPreview, Highlight, titleParts } from "./fact-preview.tsx";
import type { useFactEditor } from "./use-fact-editor.ts";

export function FactCard({
  id,
  entry,
  draft,
  library,
  editor,
  active,
  activate,
  finish,
  terms,
  highlighted,
}: FactRow & {
  library: FactLibrary;
  editor: ReturnType<typeof useFactEditor>;
  active: boolean;
  activate: () => void;
  finish: () => void;
  terms: readonly string[];
  highlighted: boolean;
}) {
  const edit = editor.edits.get(id);
  const form = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const { title, detail } = titleParts(draft, library);
  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const panel = form.current;
      if (!panel?.contains(document.activeElement))
        panel?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);
  function close() {
    finish();
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }
  return (
    <article
      data-fact-card={id}
      data-editing={active}
      data-imported={highlighted || undefined}
      className="fact-item relative px-4 py-3"
      onCompositionStart={() => editor.composition(id, true)}
      onCompositionEnd={() => editor.composition(id, false)}
      onKeyDown={(event) => {
        if (active && !edit?.composing && exitsEdit(event)) close();
      }}
    >
      {!active && (
        <button
          type="button"
          ref={trigger}
          onClick={activate}
          aria-label={`编辑 ${detail ? `${title} · ${detail}` : title}`}
          className="fact-hit absolute inset-0 focus-visible:-outline-offset-2"
        />
      )}
      <div className="flex min-h-6 flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="min-w-0 text-sm font-semibold break-words">
          <Highlight text={title} terms={terms} />
          {detail && (
            <span className="font-normal text-muted">
              {" "}
              · <Highlight text={detail} terms={terms} />
            </span>
          )}
        </h3>
        <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 max-md:w-full max-md:[&>.fact-actions]:ml-auto">
          <FactPeriod draft={draft} terms={terms} />
          {active && (
            <FactSaveStatus
              busy={!!edit?.busy}
              saved={!!edit?.saved && !edit.failure && !edit.grouping}
            />
          )}
          {entry && <FactActions entry={entry} editor={editor} finish={finish} />}
          {active && (
            <Button size="sm" onClick={close}>
              完成编辑
            </Button>
          )}
        </div>
      </div>
      <div
        className="fact-reveal pointer-events-none relative"
        data-open={!active}
        aria-hidden={active}
      >
        <div>
          <FactPreview draft={draft} library={library} terms={terms} />
        </div>
      </div>
      <FactError id={id} editor={editor} finish={finish} />
      {edit && (
        <div className="fact-reveal relative" data-open={active} inert={!active}>
          <div>
            <div className="mt-3 border-t border-edge pt-3" ref={form}>
              <FactFields
                draft={draft}
                library={library}
                onChange={(next) => editor.change(id, next)}
              />
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
