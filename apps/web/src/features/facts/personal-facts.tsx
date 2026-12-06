import type { FactLibrary } from "@daijob/core/schema";
import { useEffect, useRef, type ChangeEvent } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { cn } from "../../lib/class-name.ts";
import { exitsEdit, FactActions, FactError, FactSaveStatus } from "./fact-controls.tsx";
import type { FactRow, Group } from "./fact-groups.tsx";
import { Highlight, titleParts } from "./fact-preview.tsx";
import type { useFactEditor } from "./use-fact-editor.ts";

type Editor = ReturnType<typeof useFactEditor>;

function PersonalField({
  row,
  library,
  editor,
  group,
  terms,
  active,
  focus,
  activate,
  finish,
  highlighted,
}: {
  row: FactRow;
  library: FactLibrary;
  editor: Editor;
  group: Group;
  terms: readonly string[];
  active: boolean;
  focus: boolean;
  activate: () => void;
  finish: () => void;
  highlighted: boolean;
}) {
  const { id, entry } = row;
  const edit = editor.edits.get(id);
  const draft = active ? (edit?.frame.draft ?? row.draft) : row.draft;
  const { title } = titleParts(draft, library);
  const summary = draft.fields.field === "summary";
  const value = draft.fields.value ?? "";
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    const frame = requestAnimationFrame(() =>
      field.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true }),
    );
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  const setField = (key: string, value: string) =>
    editor.change(id, { ...draft, fields: { ...draft.fields, [key]: value } });
  return (
    <div
      data-fact-card={id}
      data-imported={highlighted || undefined}
      className={cn("fact-item relative min-w-0 px-4 py-3", summary && "col-span-full")}
      onCompositionStart={() => editor.composition(id, true)}
      onCompositionEnd={() => editor.composition(id, false)}
    >
      {!active && (
        <button
          type="button"
          onClick={activate}
          className="fact-hit absolute inset-0 rounded-control focus-visible:-outline-offset-2"
          aria-label={`编辑${group.title}（${title}）`}
        />
      )}
      <div className="flex min-h-7 items-start gap-2">
        {active ? (
          <div className="grid min-w-0 flex-1 gap-2" ref={field}>
            {!entry && group.id === "personal" && (
              <Field label="信息类型">
                {(props) => (
                  <Select
                    {...props}
                    value={draft.fields.field ?? "name"}
                    options={library.personalFields.filter(
                      (choice) => choice.value !== "targetRole",
                    )}
                    onValueChange={(value) => setField("field", value)}
                  />
                )}
              </Field>
            )}
            <Field label={title}>
              {(props) => {
                const control = {
                  ...props,
                  required: true,
                  value,
                  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
                    setField("value", event.target.value),
                };
                return summary ? <Textarea {...control} rows={2} /> : <Input {...control} />;
              }}
            </Field>
          </div>
        ) : (
          <dl className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-3 break-words">
            <dt className="text-muted">{title}</dt>
            <dd className="whitespace-pre-wrap">
              <Highlight text={value} terms={terms} />
            </dd>
          </dl>
        )}
        {entry && (
          <div className="flex shrink-0 items-center gap-1 self-center">
            <FactActions entry={entry} editor={editor} finish={finish} />
          </div>
        )}
      </div>
      <FactError id={id} editor={editor} finish={finish} />
    </div>
  );
}

export function PersonalFacts({
  group,
  items,
  library,
  editor,
  activeId,
  setActive,
  finish,
  terms,
  highlighted,
}: {
  group: Group;
  items: FactRow[];
  library: FactLibrary;
  editor: Editor;
  activeId: string | undefined;
  setActive: (id: string) => void;
  finish: (id: string) => void;
  terms: readonly string[];
  highlighted: ReadonlySet<string>;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const active = items.some((item) => item.id === activeId);
  const states = items.map(({ id }) => editor.edits.get(id));
  function close() {
    if (!activeId) return;
    finish(activeId);
    requestAnimationFrame(() =>
      panel.current
        ?.querySelector<HTMLElement>(`[data-fact-card="${CSS.escape(activeId)}"] .fact-hit`)
        ?.focus({ preventScroll: true }),
    );
  }
  return (
    <div
      ref={panel}
      onKeyDown={(event) => {
        if (active && !states.some((state) => state?.composing) && exitsEdit(event)) close();
      }}
    >
      {active && (
        <div className="flex justify-end gap-2 border-b border-edge px-4 py-2">
          <FactSaveStatus
            busy={states.some((state) => state?.busy)}
            saved={
              !states.some((state) => state?.grouping || state?.failure) &&
              states.some((state) => state?.saved)
            }
          />
          <Button variant="secondary" size="sm" onClick={close}>
            完成编辑
          </Button>
        </div>
      )}
      <div className="personal-facts grid sm:grid-cols-2">
        {items.map((row) => (
          <PersonalField
            key={row.id}
            row={row}
            group={group}
            library={library}
            terms={terms}
            editor={editor}
            active={active}
            focus={activeId === row.id}
            highlighted={highlighted.has(row.id)}
            activate={() => setActive(row.id)}
            finish={() => finish(row.id)}
          />
        ))}
      </div>
    </div>
  );
}
