import * as R from "@radix-ui/react-switch";
import type { ComponentProps } from "react";
import { cn } from "../../lib/class-name.ts";
export function Switch({ className, ...props }: ComponentProps<typeof R.Root>) {
  return (
    <R.Root
      {...props}
      className={cn(
        "inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-control-edge bg-subtle p-0.5 transition-colors data-[state=checked]:border-action data-[state=checked]:bg-action disabled:opacity-55 aria-invalid:border-danger",
        className,
      )}
    >
      <R.Thumb className="size-3.5 rounded-full bg-muted transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-on-action" />
    </R.Root>
  );
}
