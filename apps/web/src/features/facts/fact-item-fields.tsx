import type { FactDraft } from "@daijob/core/schema";
import { Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../components/ui/button.tsx";
import { IconButton } from "../../components/ui/icon-button.tsx";
import { Select } from "../../components/ui/select.tsx";
import { Textarea } from "../../components/ui/textarea.tsx";

const attributionOptions = [
  { value: "clear", label: "不标注" },
  { value: "personal", label: "本人贡献" },
  { value: "team", label: "团队成果" },
];

export function ItemFields({
  label,
  items,
  onChange,
}: {
  label: string;
  items: FactDraft["items"][string];
  onChange: (items: FactDraft["items"][string]) => void;
}) {
  const [focusItem, setFocusItem] = useState<string>();
  const textarea = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focusItem) textarea.current?.focus({ preventScroll: true });
  }, [focusItem]);
  return (
    <fieldset className="col-span-full grid min-w-0 gap-2">
      <legend className="mb-2 font-medium">{label}</legend>
      {items.map((item, index) => (
        <div
          key={item.id}
          className="grid min-w-0 items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
        >
          <Textarea
            ref={focusItem === item.id ? textarea : undefined}
            aria-label={`${label}第 ${index + 1} 条`}
            className="min-h-16"
            rows={2}
            value={item.text}
            onChange={(event) => {
              const text = event.target.value;
              onChange(items.map((entry) => (entry.id === item.id ? { ...entry, text } : entry)));
            }}
          />
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1">
            <Select
              aria-label={`${label}第 ${index + 1} 条贡献归属`}
              placeholder="贡献归属"
              value={item.attribution ?? ""}
              options={attributionOptions}
              onValueChange={(value) =>
                onChange(
                  items.map((entry) => {
                    if (item.id !== entry.id) return entry;
                    return {
                      id: entry.id,
                      text: entry.text,
                      ...(value === "personal" || value === "team" ? { attribution: value } : {}),
                    };
                  }),
                )
              }
            />
            <IconButton
              aria-label={`移除${label}第 ${index + 1} 条`}
              onClick={() => onChange(items.filter((entry) => entry.id !== item.id))}
            >
              <X className="size-4" aria-hidden />
            </IconButton>
          </div>
        </div>
      ))}
      <Button
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() => {
          const id = crypto.randomUUID();
          onChange([...items, { id, text: "" }]);
          setFocusItem(id);
        }}
      >
        <Plus className="size-4" aria-hidden />
        添加{label}
      </Button>
    </fieldset>
  );
}
