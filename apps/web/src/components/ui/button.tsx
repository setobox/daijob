import { LoaderCircle } from "lucide-react";
import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/class-name.ts";

const variants = {
  primary: "border-transparent bg-action text-on-action hover:bg-action-hover",
  secondary: "border-control-edge bg-panel text-ink hover:bg-subtle",
  ghost: "border-transparent text-muted hover:bg-subtle hover:text-ink",
  danger: "border-transparent bg-danger text-on-danger hover:opacity-85",
};

const sizes = {
  sm: "min-h-8 gap-1.5 px-2 text-xs",
  md: "min-h-9 gap-2 px-3 text-sm",
  lg: "min-h-11 gap-2 px-4 text-sm",
};

type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-control border font-medium motion-safe:transition-colors disabled:opacity-55",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {loading && <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />}
      {children}
    </button>
  );
}
