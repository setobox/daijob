import * as R from "@radix-ui/react-select";
import { Check, ChevronDown } from "lucide-react";
import type { AriaAttributes } from "react";
export type Choice = { value: string; label: string; disabled?: boolean };
export type ChoiceProps = Pick<
  AriaAttributes,
  "aria-label" | "aria-invalid" | "aria-describedby" | "aria-labelledby"
> & {
  id?: string;
  options: readonly Choice[];
  value?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
};
export function Select({
  options,
  value,
  onValueChange,
  placeholder = "请选择",
  disabled,
  ...control
}: ChoiceProps) {
  return (
    <R.Root
      {...(value !== undefined && { value })}
      {...(onValueChange && { onValueChange })}
      {...(disabled !== undefined && { disabled })}
    >
      <R.Trigger
        {...control}
        className="ui-control flex items-center justify-between gap-3 text-left data-placeholder:text-muted [&>span:first-child]:truncate"
      >
        <R.Value placeholder={placeholder} />
        <R.Icon asChild>
          <ChevronDown className="size-4 shrink-0 text-muted" />
        </R.Icon>
      </R.Trigger>
      <R.Portal>
        <R.Content position="popper" sideOffset={4} align="start" className="ui-menu select-menu">
          <R.Viewport>
            {options.map((option) => (
              <R.Item
                key={option.value}
                {...(option.disabled && { disabled: true })}
                value={option.value}
                className="ui-option"
              >
                <R.ItemText>
                  <span title={option.label} className="block min-w-0 truncate">
                    {option.label}
                  </span>
                </R.ItemText>
                <R.ItemIndicator className="ml-auto shrink-0">
                  <Check className="size-4" />
                </R.ItemIndicator>
              </R.Item>
            ))}
          </R.Viewport>
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
