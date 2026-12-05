import * as R from "@radix-ui/react-checkbox";
import { Check, Minus } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "../../lib/class-name.ts";
export function Checkbox({ className, ...props }: ComponentProps<typeof R.Root>) {
  return (
    <R.Root {...props} className={cn("ui-check rounded-label", className)}>
      <R.Indicator className="group">
        <Check className="size-3.5 group-data-[state=indeterminate]:hidden" />
        <Minus className="hidden size-3.5 group-data-[state=indeterminate]:block" />
      </R.Indicator>
    </R.Root>
  );
}
