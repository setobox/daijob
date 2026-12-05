import { X } from "lucide-react";
import { useRef, useState, type ComponentProps } from "react";
import { IconButton } from "./icon-button.tsx";

const separators = /[,，、;；\n\r\t]+/u;
const limit = 40;
type Props = Pick<
  ComponentProps<"input">,
  "id" | "aria-label" | "aria-describedby" | "aria-invalid" | "disabled" | "placeholder"
> & { value: readonly string[]; onValueChange: (tags: string[]) => void; single?: boolean };
export function TagInput({
  value,
  onValueChange,
  disabled,
  single = false,
  placeholder = "添加标签",
  ...props
}: Props) {
  const [draft, setDraft] = useState("");
  const composing = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState("");
  function setSingle(raw: string) {
    const tag = raw.trim();
    if (tag !== (value[0] ?? "")) onValueChange(tag ? [tag] : []);
  }
  function commit(raw: string) {
    if (single) {
      if (raw) setSingle(raw);
      setDraft("");
      return;
    }
    const next = new Set(value);
    let message = "";
    for (const part of raw.split(separators)) {
      const tag = part.trim();
      if (!tag || next.has(tag)) continue;
      if (Array.from(tag).length > limit) {
        message = "每个标签最多 40 字";
        continue;
      }
      if (next.size >= limit) {
        message = "最多添加 40 个标签";
        break;
      }
      next.add(tag);
    }
    if (next.size !== value.length) onValueChange([...next]);
    setDraft("");
    setNotice(message);
  }
  return (
    <div className="min-w-0">
      <div className="ui-control flex min-h-11 flex-wrap items-center gap-1.5 p-1.5 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus has-[:disabled]:opacity-65 has-[input[aria-invalid=true]]:border-danger">
        {(!single || !draft ? value : []).map((tag) => (
          <span
            key={tag}
            className="inline-flex max-w-full items-center gap-1 rounded-label bg-brand-soft py-0.5 pr-0.5 pl-2 text-xs font-medium text-brand-text"
          >
            <span className="truncate">{tag}</span>
            <IconButton
              aria-label={`移除${tag}`}
              disabled={disabled}
              size="icon-sm"
              className="size-5 text-brand-text"
              onClick={() => {
                onValueChange(value.filter((item) => item !== tag));
                input.current?.focus();
              }}
            >
              <X className="size-3" />
            </IconButton>
          </span>
        ))}
        <input
          {...props}
          ref={input}
          disabled={disabled}
          value={draft}
          placeholder={placeholder}
          className="min-h-6 w-20 min-w-16 flex-1 px-1 placeholder:text-muted focus-visible:outline-none"
          onChange={(event) => {
            const raw = event.target.value;
            if (!composing.current && !single && separators.test(raw)) commit(raw);
            else {
              setDraft(raw);
              if (single && !composing.current) setSingle(raw);
            }
          }}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            if (single) setSingle(event.currentTarget.value);
          }}
          onBlur={(event) => {
            if (!composing.current) commit(event.currentTarget.value);
          }}
          onKeyDown={(event) => {
            if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" || (!single && [",", "，"].includes(event.key))) {
              event.preventDefault();
              commit(draft);
            }
            if (event.key === "Backspace" && !draft && value.length) {
              event.preventDefault();
              onValueChange(value.slice(0, -1));
            }
          }}
          onPaste={(event) => {
            if (single || composing.current) return;
            const pasted = event.clipboardData.getData("text");
            if (!pasted) return;
            event.preventDefault();
            const el = event.currentTarget;
            commit(
              draft.slice(0, el.selectionStart ?? draft.length) +
                pasted +
                draft.slice(el.selectionEnd ?? draft.length),
            );
          }}
        />
      </div>
      {notice && (
        <p role="status" className="mt-1 text-xs text-danger">
          {notice}
        </p>
      )}
    </div>
  );
}
