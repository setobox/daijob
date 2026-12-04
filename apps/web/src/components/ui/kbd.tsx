import type { ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded-label border border-edge bg-subtle px-1.5 py-0.5 font-sans text-xs leading-none whitespace-nowrap text-muted">
      {children}
    </kbd>
  );
}
