import { LoaderCircle } from "lucide-react";
import { cn } from "../../lib/class-name.ts";
export function Spinner({ className, label = "加载中" }: { className?: string; label?: string }) {
  return (
    <span role="status" className={cn("inline-flex shrink-0", className)}>
      <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
