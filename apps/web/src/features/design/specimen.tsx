import type { ReactNode } from "react";
export function Specimen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2">
      <h3 className="text-xs font-medium text-muted">{label}</h3>
      <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="mb-7 scroll-mt-4">
      <h2 className="mb-3 flex items-center gap-3 font-semibold">
        <span aria-hidden="true" className="h-4 w-1 rounded-full bg-brand-accent" />
        {title}
      </h2>
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">{children}</div>
    </section>
  );
}
