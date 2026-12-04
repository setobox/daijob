import type { LucideIcon } from "lucide-react";
import { useEffect, type ReactNode } from "react";

export function Page({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · Daijob`;
  }, [title]);

  return (
    <>
      <header className="flex min-h-rail flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl leading-tight font-semibold tracking-tight">{title}</h1>
        {action}
      </header>
      {children}
    </>
  );
}

export function EmptyState({
  icon: Icon,
  heading,
  description,
  action,
}: {
  icon: LucideIcon;
  heading: string;
  description: ReactNode;
  action: ReactNode;
}) {
  return (
    <section aria-label={heading} className="grid justify-items-center text-center">
      <div
        aria-hidden="true"
        className="mb-4 grid size-12 place-items-center rounded-panel bg-subtle text-muted"
      >
        <Icon className="size-6" strokeWidth={1.7} />
      </div>
      <h2 className="text-base leading-tight font-semibold">{heading}</h2>
      <div className="mt-2 max-w-measure text-sm text-muted">{description}</div>
      <div className="mt-4">{action}</div>
    </section>
  );
}
