import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/class-name.ts";
export function Textarea({ className, rows = 2, ...props }: ComponentPropsWithRef<"textarea">) {
  return (
    <textarea
      {...props}
      rows={rows}
      className={cn(
        "ui-control field-sizing-content min-h-18 max-h-48 resize-none overflow-y-auto",
        className,
      )}
    />
  );
}
