import { toast, Toaster } from "sonner";

export function showComingSoon() {
  toast("即将推出");
}

export function ToastViewport() {
  return (
    <Toaster
      position="bottom-right"
      toastOptions={{
        unstyled: true,
        className:
          "rounded-panel border border-edge bg-panel px-4 py-3 text-sm text-ink shadow-high",
      }}
    />
  );
}
