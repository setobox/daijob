import * as R from "@radix-ui/react-radio-group";
import type { ComponentProps } from "react";
import type { Choice } from "./select.tsx";
export function RadioGroup({
  options,
  ...props
}: ComponentProps<typeof R.Root> & { options: readonly Choice[] }) {
  return (
    <R.Root {...props} className="grid gap-2">
      {options.map(({ value, label, disabled }) => (
        <label key={value} className="inline-flex items-center gap-2 has-disabled:opacity-55">
          <R.Item value={value} {...(disabled && { disabled })} className="ui-check rounded-full">
            <R.Indicator className="size-1.5 rounded-full bg-on-action" />
          </R.Item>
          {label}
        </label>
      ))}
    </R.Root>
  );
}
