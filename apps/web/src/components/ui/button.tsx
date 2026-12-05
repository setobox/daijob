import { Slot, Slottable } from "@radix-ui/react-slot";
import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/class-name.ts";
import { Spinner } from "./spinner.tsx";

const variants = {
  primary: "border-transparent bg-action text-on-action",
  secondary: "border-control-edge bg-panel text-ink",
  ghost: "border-transparent text-muted",
  danger: "border-transparent bg-danger-action text-on-danger",
};
const hover = {
  primary: "hover:bg-action-hover",
  secondary: "hover:bg-subtle",
  ghost: "hover:bg-subtle hover:text-ink",
  danger: "hover:bg-danger-action-hover",
};
const sizes = {
  sm: "min-h-8 gap-1.5 px-2 text-xs",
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
    "inline-flex shrink-0 items-center justify-center rounded-control border font-medium motion-safe:transition-colors",
    variants[variant],
    sizes[size],
    !blocked && hover[variant],
    disabled && "cursor-not-allowed opacity-55",
    loading && !disabled && "cursor-wait",
    className,
  );
  const indicator = loading && <Spinner className="delayed-indicator" />;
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
        {indicator}
        <Slottable>{children}</Slottable>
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
      {indicator}
      {children}
    </button>
  );
}
