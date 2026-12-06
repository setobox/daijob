import { UploadCloud } from "lucide-react";
import { createPortal } from "react-dom";

export function ImportOverlay() {
  return createPortal(
    <div
      role="status"
      className="pointer-events-none fixed inset-0 z-[70] grid place-items-center bg-scrim p-gutter"
    >
      <div className="absolute inset-4 rounded-feature border-2 border-dashed border-brand" />
      <div className="relative grid w-[min(28rem,90vw)] justify-items-center gap-3 rounded-feature border border-edge bg-panel px-6 py-9 text-center shadow-high">
        <span className="grid size-14 place-items-center rounded-panel bg-brand-soft text-brand-text">
          <UploadCloud aria-hidden className="size-7" />
        </span>
        <p className="text-xl font-semibold">松开以导入</p>
        <p className="text-muted">PDF、Word、截图或文本文件</p>
      </div>
    </div>,
    document.body,
  );
}
