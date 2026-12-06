import type { FactDraft, FactLibrary } from "@daijob/core/schema";
import { Field } from "../../components/ui/field.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { FactFields } from "../facts/fact-fields.tsx";

export function ImportFactFields({
  draft,
  library,
  setDraft,
  isNew,
}: {
  draft: FactDraft;
  library: FactLibrary;
  setDraft: (value: FactDraft) => void;
  isNew?: boolean;
}) {
  if (draft.type !== "personal")
    return <FactFields draft={draft} library={library} onChange={setDraft} />;
  const field = draft.fields.field ?? "name";
  const label = library.personalFields.find(({ value }) => value === field)?.label ?? "信息内容";
  return (
    <div className="grid gap-3">
      {isNew && (
        <Field label="信息类型">
          {(props) => (
            <Select
              {...props}
              value={field}
              options={library.personalFields}
              onValueChange={(value) =>
                setDraft({ ...draft, fields: { ...draft.fields, field: value } })
              }
            />
          )}
        </Field>
      )}
      <Field label={label}>
        {(props) => (
          <Textarea
            {...props}
            required
            rows={3}
            value={draft.fields.value ?? ""}
            onChange={(event) =>
              setDraft({ ...draft, fields: { ...draft.fields, field, value: event.target.value } })
            }
          />
        )}
      </Field>
    </div>
  );
}
