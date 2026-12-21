import type { FactDraft, FactLibrary } from "@daijob/core/schema";
import { Checkbox } from "../../components/ui/checkbox.tsx";
import { Field } from "../../components/ui/field.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Switch } from "../../components/ui/switch.tsx";
import { TagInput } from "../../components/ui/tag-input.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";
import { ItemFields } from "./fact-item-fields.tsx";
import { formatMonth } from "./fact-preview.tsx";

const unset = "unset";
const booleanOptions = [
  { value: unset, label: "未填写" },
  { value: "yes", label: "是" },
  { value: "no", label: "否" },
];
export function FactFields({
  draft,
  library,
  onChange,
}: {
  draft: FactDraft;
  library: FactLibrary;
  onChange: (value: FactDraft) => void;
}) {
  const fields = library.types.find((type) => type.type === draft.type)?.fields ?? [];
  function setField(key: string, value: string) {
    const fields = { ...draft.fields, [key]: value };
    if (key === "current" && value === "yes") delete fields.end;
    onChange({ ...draft, fields });
  }
  const skillLevels = [{ value: unset, label: "未填写" }, ...library.skillLevels];
  return (
    <div className="grid min-w-0 gap-x-4 gap-y-3 sm:grid-cols-2">
      {fields.map(({ key, label, kind, required }) => {
        if (key === "current") return null;
        if (kind === "items")
          return (
            <ItemFields
              key={key}
              label={label}
              items={draft.items[key] ?? []}
              onChange={(items) => onChange({ ...draft, items: { ...draft.items, [key]: items } })}
            />
          );
        const value = draft.fields[key] ?? "";
        const multiline = key === "selfAssessment";
        if (kind === "month")
          return (
            <div key={key} className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-1">
              <div className="min-w-28 flex-1">
                <Field label={label}>
                  {(props) => (
                    <Input
                      {...props}
                      value={formatMonth(value)}
                      placeholder={
                        key === "end" && draft.fields.current === "yes" ? "" : "如 2024.06"
                      }
                      disabled={key === "end" && draft.fields.current === "yes"}
                      onChange={(event) => setField(key, formatMonth(event.target.value))}
                    />
                  )}
                </Field>
              </div>
              {key === "end" && (
                <label className="flex min-h-9 cursor-pointer items-center gap-2 whitespace-nowrap">
                  <Checkbox
                    checked={draft.fields.current === "yes"}
                    onCheckedChange={(checked) =>
                      setField("current", checked === true ? "yes" : "no")
                    }
                  />
                  至今
                </label>
              )}
            </div>
          );
        if (key === "internship")
          return (
            <label
              key={key}
              className="flex min-h-8 cursor-pointer items-center gap-2 justify-self-start"
            >
              <Switch
                checked={value === "yes"}
                onCheckedChange={(checked) => setField(key, checked ? "yes" : "no")}
              />
              {label}
            </label>
          );
        return (
          <div key={key} className={multiline ? "col-span-full" : undefined}>
            <Field label={label}>
              {(props) => {
                if (kind === "boolean" || kind === "level")
                  return (
                    <Select
                      {...props}
                      options={kind === "boolean" ? booleanOptions : skillLevels}
                      value={value || unset}
                      onValueChange={(next) => setField(key, next === unset ? "" : next)}
                    />
                  );
                if (draft.type === "skill" && key === "name")
                  return (
                    <TagInput
                      {...props}
                      single
                      value={value ? [value] : []}
                      placeholder="输入技能名称"
                      onValueChange={(tags) => setField(key, tags.at(-1) ?? "")}
                    />
                  );
                if (multiline)
                  return (
                    <Textarea
                      {...props}
                      required={required}
                      rows={3}
                      value={value}
                      onChange={(event) => setField(key, event.target.value)}
                    />
                  );
                return (
                  <Input
                    {...props}
                    required={required}
                    value={value}
                    onChange={(event) => setField(key, event.target.value)}
                  />
                );
              }}
            </Field>
          </div>
        );
      })}
    </div>
  );
}
