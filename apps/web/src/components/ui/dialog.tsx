import * as R from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useRef, type ReactNode, type ReactElement, type ComponentProps } from "react";
import { IconButton } from "./icon-button.tsx";

const formControls =
  '[data-dialog-initial], input:not([type="hidden"]), textarea, select, [role="combobox"], [role="checkbox"], [role="switch"], [role="radio"], [contenteditable="true"]';

function canFocus(element: HTMLElement) {
  return (
    element.tabIndex >= 0 &&
    !element.matches(':disabled, [aria-disabled="true"]') &&
    !element.closest("[hidden], [inert]") &&
    (element.checkVisibility?.({ visibilityProperty: true }) ?? true)
  );
}

export function Dialog({
  trigger,
  title,
  description,
  children,
  footer,
  width = "default",
  showClose = true,
  ...root
}: ComponentProps<typeof R.Root> & {
  trigger?: ReactElement;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  width?: "default" | "wide";
  showClose?: boolean;
}) {
  const content = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(null);

  return (
    <R.Root {...root}>
      {trigger && <R.Trigger asChild>{trigger}</R.Trigger>}
      <R.Portal>
        <R.Overlay className="ui-overlay" />
        <R.Content
          ref={content}
          {...(!description && { "aria-describedby": undefined })}
          className="ui-dialog"
          data-width={width}
          onOpenAutoFocus={(event) => {
            previous.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
            const panel = content.current;
            if (!panel) return;
            const firstControl = Array.from(panel.querySelectorAll<HTMLElement>(formControls)).find(
              canFocus,
            );
            const actions = Array.from(
              panel.querySelectorAll<HTMLElement>("footer button, footer a[href]"),
            ).filter(canFocus);
            const primary =
              actions.find((action) => action.matches('[data-dialog-primary], [type="submit"]')) ??
              actions.at(-1);
            const target = firstControl ?? primary;
            if (target) {
              event.preventDefault();
              target.focus({ preventScroll: true });
            }
          }}
          onCloseAutoFocus={(event) => {
            const target = previous.current;
            if (!trigger && target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
        >
          <header className="flex items-center justify-between gap-4">
            <R.Title className="text-base font-semibold">{title}</R.Title>
            {showClose && (
              <R.Close asChild>
                <IconButton aria-label="关闭对话框" size="icon-sm">
                  <X className="size-4" />
                </IconButton>
              </R.Close>
            )}
          </header>
          {description && (
            <R.Description className="mt-1 text-sm text-muted">{description}</R.Description>
          )}
          {children && <div className="mt-4">{children}</div>}
          {footer && <footer className="ui-dialog-footer">{footer}</footer>}
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
export const DialogClose = R.Close;
