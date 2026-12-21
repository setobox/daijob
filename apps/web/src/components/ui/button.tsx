import { Slot, Slottable } from "@radix-ui/react-slot";
import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/class-name.ts";
import { LoadingDots } from "./loading-dots.tsx";

const variants = {
  primary: "border-transparent bg-action text-on-action",
  secondary: "border-edge bg-panel text-ink",
  ghost: "border-transparent text-muted",
  danger: "border-transparent bg-danger-action text-on-danger",
};
const hover = {
  primary: "hover:bg-action-hover",
  secondary: "hover:bg-subtle hover:border-control-edge",
  ghost: "hover:bg-subtle hover:text-ink",
  danger: "hover:bg-danger-action-hover",
};
const sizes = {
  sm: "min-h-8 gap-1.5 px-2.5 text-xs",
  md: "min-h-9 gap-2 px-3 text-sm",
  lg: "min-h-11 gap-2 px-4 text-sm",
  "icon-sm": "size-8",
  icon: "size-9",
  "icon-lg": "size-11",
};
export type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  loading?: boolean;
  asChild?: boolean;
};

/**
 * 加载时保留文案占位，避免按钮宽度变化。
 */
export function Button({
  variant = "primary",
  size = "md",
  asChild = false,
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  const blocked = disabled || loading;
  const classes = cn(
    "relative inline-flex shrink-0 items-center justify-center rounded-control border font-medium transition-colors active:scale-[0.985]",
    variants[variant],
    sizes[size],
    !blocked && hover[variant],
    disabled && "cursor-not-allowed active:scale-100",
    disabled && (variant === "primary" || variant === "danger")
      ? "border-edge bg-subtle text-muted"
      : disabled && "opacity-60",
    loading && !disabled && "cursor-wait active:scale-100",
    className,
  );
  const indicator = loading && (
    <span className="pointer-events-none absolute inset-0 grid place-items-center">
      <LoadingDots />
    </span>
  );
  if (asChild)
    return (
      <Slot
        {...props}
        className={classes}
        aria-disabled={blocked || undefined}
        aria-busy={loading || undefined}
        {...(blocked && {
          tabIndex: -1,
          onClickCapture: (event) => {
            event.preventDefault();
            event.stopPropagation();
          },
        })}
      >
        <Slottable child={children}>
          {(content) =>
            loading ? (
              <span className="inline-flex items-center gap-[inherit] opacity-0">{content}</span>
            ) : (
              content
            )
          }
        </Slottable>
        {indicator}
      </Slot>
    );
  return (
    <button
      {...props}
      type={type}
      disabled={blocked}
      aria-busy={loading || undefined}
      className={classes}
    >
      <span
        className={cn("inline-flex items-center justify-center gap-1.5", loading && "opacity-0")}
      >
        {children}
      </span>
      {indicator}
    </button>
  );
}
