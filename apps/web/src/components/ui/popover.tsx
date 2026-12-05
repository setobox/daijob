import * as R from "@radix-ui/react-popover";
import type { ReactNode, ReactElement, ComponentProps } from "react";
import { cn } from "../../lib/class-name.ts";
export function Popover({
  trigger,
  children,
  label,
  className,
  align = "start",
  ...props
}: ComponentProps<typeof R.Root> & {
  trigger: ReactElement;
  children: ReactNode;
  label: string;
  className?: string;
  align?: "start" | "center" | "end";
}) {
  return (
    <R.Root modal {...props}>
      <R.Trigger asChild>{trigger}</R.Trigger>
      <R.Portal>
        <R.Content
          aria-label={label}
          align={align}
          sideOffset={6}
          className={cn(
            "ui-menu max-w-[var(--radix-popover-content-available-width)] p-3",
            className,
          )}
        >
          {children}
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
