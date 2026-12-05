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
