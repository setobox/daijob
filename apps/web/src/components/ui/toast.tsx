import { CircleCheck, CircleAlert, Undo2 } from "lucide-react";
import { toast, Toaster } from "sonner";
export function showComingSoon() {
  toast("即将推出");
}
export function showSuccess(message: string) {
  return toast.success(message);
}
export function showError(message: string) {
  return toast.error(message);
}
export function showUndo(message: string, onUndo: () => void) {
  return toast(message, {
    duration: 5000,
    className: "undo-toast",
    icon: <Undo2 className="size-4 text-brand-text" />,
    action: { label: "撤销", onClick: onUndo },
  });
}
export function ToastViewport() {
  return (
    <Toaster
      position="bottom-right"
      containerAriaLabel="通知"
      icons={{
        success: <CircleCheck className="size-4 text-success" />,
        error: <CircleAlert className="size-4 text-danger" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast: "ui-toast",
          actionButton:
            "ml-auto shrink-0 rounded-label bg-brand-soft px-2 py-1 font-medium text-brand-text",
        },
      }}
    />
  );
}
