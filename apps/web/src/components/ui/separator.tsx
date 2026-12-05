import { cn } from "../../lib/class-name.ts";
export function Separator({ vertical = false }: { vertical?: boolean }) {
  return (
    <div
      role="separator"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      className={cn("bg-edge", vertical ? "w-px self-stretch" : "h-px w-full")}
    />
  );
}
