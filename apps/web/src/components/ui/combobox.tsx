import { Command } from "cmdk";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useState } from "react";
import { Popover } from "./popover.tsx";
import type { ChoiceProps } from "./select.tsx";
export function Combobox({
  value,
  onValueChange,
  options,
  disabled,
  placeholder = "请选择",
  ...control
}: ChoiceProps) {
  const [open, setOpen] = useState(false);
  const [local, setLocal] = useState("");
  const selected = value ?? local;
  return (
    <Popover
      label="搜索选项"
      open={open}
      onOpenChange={setOpen}
      className="w-[var(--radix-popover-trigger-width)] p-1"
      trigger={
        <button
          type="button"
          {...control}
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className="ui-control flex items-center justify-between gap-3 text-left"
        >
          <span className="truncate">
            {options.find((item) => item.value === selected)?.label ?? placeholder}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 text-muted" />
        </button>
      }
    >
      <Command
        label="搜索选项"
        onKeyDownCapture={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation();
        }}
      >
        <div className="mb-1 flex items-center gap-2 border-b border-edge px-2">
          <Search className="size-4 text-muted" />
          <Command.Input placeholder="搜索选项" className="min-h-9 min-w-0 flex-1" />
        </div>
        <Command.List className="max-h-56 overflow-y-auto">
          <Command.Empty className="p-3 text-xs text-muted">没有匹配的选项</Command.Empty>
          {options.map((item) => (
            <Command.Item
              key={item.value}
              value={item.value}
              keywords={[item.label]}
              disabled={!!item.disabled}
              className="ui-option"
              onSelect={() => {
                setLocal(item.value);
                onValueChange?.(item.value);
                setOpen(false);
              }}
            >
              <span className="truncate">{item.label}</span>
              {selected === item.value && <Check className="ml-auto size-4 shrink-0" />}
            </Command.Item>
          ))}
        </Command.List>
      </Command>
    </Popover>
  );
}
