import { cn } from "../../lib/class-name.ts";

/**
 * 三点加载指示器：带 `.busy-indicator` 标记，在减弱动效模式下仍保持可见进度反馈。
 */
export function LoadingDots({ className }: { className?: string }) {
  return (
    <span role="status" className={cn("busy-indicator inline-flex items-center gap-1", className)}>
      <span className="loading-dot size-1.5 rounded-full bg-current" />
      <span className="loading-dot size-1.5 rounded-full bg-current" />
      <span className="loading-dot size-1.5 rounded-full bg-current" />
    </span>
  );
}
