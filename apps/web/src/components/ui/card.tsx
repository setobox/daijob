import type { ComponentProps, ReactNode } from "react";
import { cn } from "../../lib/class-name.ts";
export function Card({
  heading,
  action,
  divided = false,
  children,
  className,
  ...props
}: ComponentProps<"section"> & { heading?: ReactNode; action?: ReactNode; divided?: boolean }) {
  return (
    <section
      {...props}
      className={cn("min-w-0 rounded-panel border border-edge bg-panel", className)}
    >
      {(heading || action) && (
        <header
          className={cn(
            "flex flex-wrap items-center justify-between gap-2 px-5 pt-4",
            divided && "min-h-16 border-b border-edge py-2",
          )}
        >
          <h2 className="text-base font-semibold">{heading}</h2>
          {action}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
