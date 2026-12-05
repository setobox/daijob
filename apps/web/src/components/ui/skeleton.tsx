import { cn } from "../../lib/class-name.ts";
export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("delayed-indicator block h-3 rounded-label bg-subtle", className)}
    />
  );
}
