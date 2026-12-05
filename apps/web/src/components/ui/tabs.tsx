import * as R from "@radix-ui/react-tabs";
import type { ComponentProps, ReactNode } from "react";
export function Tabs({
  label,
  items,
  ...props
}: ComponentProps<typeof R.Root> & {
  label: string;
  items: readonly { value: string; label: string; content: ReactNode; disabled?: boolean }[];
}) {
  return (
    <R.Root {...props}>
      <R.List
        aria-label={label}
        className="flex gap-4 overflow-x-auto border-b border-edge p-1 pb-0"
      >
        {items.map((item) => (
          <R.Trigger
            key={item.value}
            value={item.value}
            disabled={!!item.disabled}
            className="shrink-0 border-b-2 border-transparent px-1 py-2 text-muted transition-colors hover:text-ink focus-visible:-outline-offset-2 disabled:opacity-55 data-[state=active]:border-brand data-[state=active]:font-semibold data-[state=active]:text-brand-text"
          >
            {item.label}
          </R.Trigger>
        ))}
      </R.List>
      {items.map((item) => (
        <R.Content key={item.value} value={item.value} className="py-3">
          {item.content}
        </R.Content>
      ))}
    </R.Root>
  );
}
