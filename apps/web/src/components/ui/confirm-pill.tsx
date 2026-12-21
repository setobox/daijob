import * as PopoverPrimitive from "@radix-ui/react-popover";
import { useState, type ReactNode } from "react";
import { cn } from "../../lib/class-name.ts";
import { Button } from "./button.tsx";

/**
 * 原位展开确认条：
 * 触发按钮本身永不篡改文案或尺寸，点击后从控件原地展开轻量确认卡，按 Esc 或点外部即收起。
 */
export function ConfirmPill({
  triggerLabel,
  title,
  description,
  confirmLabel,
  cancelLabel = "取消",
  onConfirm,
  disabled = false,
  loading = false,
  danger = true,
  align = "end",
  className,
  children,
}: {
  triggerLabel?: string;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void | Promise<void>;
  disabled?: boolean;
  loading?: boolean;
  danger?: boolean;
  align?: "start" | "center" | "end";
  className?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  function handleConfirm() {
    setOpen(false);
    void onConfirm();
  }

  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <PopoverPrimitive.Trigger asChild>
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled}
          loading={loading}
          className={cn(danger && !disabled && "hover:border-danger hover:text-danger", className)}
        >
          {children ?? triggerLabel}
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align={align}
          sideOffset={6}
          className="ui-menu z-50 w-64 rounded-panel p-3 text-left"
        >
          <p className="text-sm font-medium text-ink">{title}</p>
          {description && <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>}
          <div className="mt-3 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              {cancelLabel}
            </Button>
            <Button size="sm" variant={danger ? "danger" : "primary"} onClick={handleConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}
