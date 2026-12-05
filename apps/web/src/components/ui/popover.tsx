import * as R from "@radix-ui/react-popover";
import type { ReactNode, ReactElement, ComponentProps } from "react";
import { cn } from "../../lib/class-name.ts";
export function Popover({
  trigger,
  children,
  label,
  className,
  align = "start",
  contentProps,
  ...props
}: ComponentProps<typeof R.Root> & {
  trigger: ReactElement;
  children: ReactNode;
  label: string;
  className?: string;
  align?: "start" | "center" | "end";
  contentProps?: Omit<ComponentProps<typeof R.Content>, "children" | "className" | "align">;
}) {
  return (
    <R.Root modal {...props}>
      <R.Trigger asChild>{trigger}</R.Trigger>
      <R.Portal>
        <R.Content
          {...contentProps}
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
