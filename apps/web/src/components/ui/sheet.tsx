import * as R from "@radix-ui/react-dialog";
import { useRef, type ComponentProps } from "react";
import { cn } from "../../lib/class-name.ts";
export const Sheet = R.Root;
export const SheetTrigger = R.Trigger;
export const SheetTitle = R.Title;
export const SheetDescription = R.Description;
export const SheetClose = R.Close;
export function SheetContent({ children, className, ...props }: ComponentProps<typeof R.Content>) {
  const previous = useRef<Element | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  return (
    <R.Portal>
      <R.Overlay className="ui-overlay" />
      <R.Content
        ref={panel}
        className={cn(
          "assistant-drawer fixed inset-y-0 right-0 z-40 flex w-assistant max-w-full flex-col overflow-y-auto border-l border-edge bg-panel shadow-high",
          className,
        )}
        onOpenAutoFocus={(event) => {
          previous.current = document.activeElement;
          event.preventDefault();
          panel.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          const target = previous.current;
          if (target instanceof HTMLElement && target.isConnected && target !== document.body) {
            event.preventDefault();
            target.focus();
          }
        }}
        {...props}
      >
        {children}
      </R.Content>
    </R.Portal>
  );
}
