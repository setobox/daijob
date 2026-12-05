import * as R from "@radix-ui/react-alert-dialog";
import { TriangleAlert } from "lucide-react";
import type { ReactElement } from "react";
import { Button } from "./button.tsx";
export function AlertDialog({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  trigger: ReactElement;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}) {
  return (
    <R.Root>
      <R.Trigger asChild>{trigger}</R.Trigger>
      <R.Portal>
        <R.Overlay className="ui-overlay" />
        <R.Content className="ui-dialog">
          <div className="mb-3 inline-flex rounded-control bg-danger-soft p-2 text-danger">
            <TriangleAlert className="size-5" />
          </div>
          <R.Title className="text-base font-semibold">{title}</R.Title>
          <R.Description className="mt-2 text-muted">{description}</R.Description>
          <footer className="ui-dialog-footer">
            <R.Cancel asChild>
              <Button variant="secondary">取消</Button>
            </R.Cancel>
            <R.Action asChild>
              <Button variant="danger" onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </R.Action>
          </footer>
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
