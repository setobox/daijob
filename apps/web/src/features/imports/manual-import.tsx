import type { FactDraft, FactLibrary, ImportDocument, ImportReviewView } from "@daijob/core/schema";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ApiRequestError } from "../../lib/api-request.ts";
import { addManualFact } from "./import-api.ts";
import { ImportFactFields } from "./import-fact-fields.tsx";

export function ManualImportForm({
  id,
  view,
  library,
  source,
  onAdded,
}: {
  id: string;
  view: ImportReviewView;
  library: FactLibrary;
  source: ImportDocument | undefined;
  onAdded: (view: ImportReviewView) => void;
}) {
  const [draft, setDraft] = useState<FactDraft>({ type: "employment", fields: {}, items: {} });
  const [transcriptions, setTranscriptions] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const needsTranscription = source?.attachment === "image" && !source.text;
  const transcription = source ? (transcriptions[source.id] ?? "") : "";

  function add() {
    if (!source || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError("");
    void addManualFact(
      id,
      {
        revision: view.revision,
        sourceId: source.id,
        draft,
        ...(needsTranscription && { transcription }),
      },
      controller.signal,
    )
      .then((next) => {
        setDraft({ type: draft.type, fields: {}, items: {} });
        onAdded(next);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof ApiRequestError ? cause.message : "暂时无法加入核对，请重试。");
      })
      .finally(() => {
        setSaving(false);
        request.current = null;
      });
  }

  return (
    <form
      className="grid gap-4 rounded-feature border border-edge bg-panel p-4"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <div>
        <h2 className="text-base font-semibold">手动整理</h2>
        <p className="mt-1 text-sm text-muted">从左侧原文逐条录入。在下方核对后统一入库。</p>
      </div>
      {needsTranscription && source && (
        <Field label="截图原文">
          {(props) => (
            <Textarea
              {...props}
              rows={4}
              required
              value={transcription}
              maxLength={50_000}
              onChange={(event) =>
                setTranscriptions({ ...transcriptions, [source.id]: event.target.value })
              }
              placeholder="填写截图中作为依据的原文"
            />
          )}
        </Field>
      )}
      <Field label="事实类型">
        {(props) => (
          <Select
            {...props}
            options={library.types.map(({ type, label }) => ({ value: type, label }))}
            value={draft.type}
            onValueChange={(value) => {
              const type = library.types.find((item) => item.type === value)?.type;
              if (type)
                setDraft({ type, fields: type === "personal" ? { field: "name" } : {}, items: {} });
            }}
          />
        )}
      </Field>
      <ImportFactFields isNew draft={draft} library={library} setDraft={setDraft} />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <Button
        type="submit"
        className="justify-self-start"
        loading={saving}
        disabled={!source?.text && !needsTranscription}
      >
        加入核对
      </Button>
    </form>
  );
}
