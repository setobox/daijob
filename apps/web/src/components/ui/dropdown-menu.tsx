import * as R from "@radix-ui/react-dropdown-menu";
import type { ComponentProps, ReactElement, ReactNode } from "react";
export function DropdownMenu({
  trigger,
  label,
  items,
  onCloseAutoFocus,
}: {
  trigger: ReactElement;
  label: string;
  onCloseAutoFocus?: ComponentProps<typeof R.Content>["onCloseAutoFocus"];
  items: readonly {
    label: string;
    icon?: ReactNode;
    onSelect: () => void;
    disabled?: boolean;
    danger?: boolean;
  }[];
}) {
  return (
    <R.Root>
      <R.Trigger asChild>{trigger}</R.Trigger>
      <R.Portal>
        <R.Content
          aria-label={label}
          align="start"
          sideOffset={6}
          className="ui-menu min-w-40"
          onCloseAutoFocus={onCloseAutoFocus}
        >
          {items.map((item) => (
            <R.Item
              key={item.label}
              className={item.danger ? "ui-option text-danger" : "ui-option"}
              disabled={!!item.disabled}
              onSelect={item.onSelect}
            >
              {item.icon}
              {item.label}
            </R.Item>
          ))}
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
