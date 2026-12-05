import { useId, type ReactNode } from "react";
type ControlProps = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };
export function Field({
  label,
  description,
  error,
  children,
}: {
  label: string;
  description?: string;
  error?: string;
  children: (props: ControlProps) => ReactNode;
}) {
  const id = useId();
  const hint = description || error ? id + "-hint" : undefined;
  return (
    <div className="grid min-w-0 content-start gap-1.5">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children({
        id,
        ...(error && { "aria-invalid": true }),
        ...(hint && { "aria-describedby": hint }),
      })}
      {hint && (
        <p
          id={hint}
          role={error ? "alert" : undefined}
          className={error ? "text-xs text-danger" : "text-xs text-muted"}
        >
          {error || description}
        </p>
      )}
    </div>
  );
}
