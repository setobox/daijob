import { cn } from "../../lib/class-name.ts";
import { Button, type ButtonProps } from "./button.tsx";
import { Tooltip } from "./tooltip.tsx";
export function IconButton({
  "aria-label": label,
  size = "icon",
  variant = "ghost",
  className,
  ...props
}: Omit<ButtonProps, "size" | "asChild"> & {
  "aria-label": string;
  size?: "icon-sm" | "icon" | "icon-lg";
}) {
  const button = (
    <Button
      {...props}
      aria-label={label}
      size={size}
      variant={variant}
      className={cn(
        className,
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
      )}
    />
  );
  return (
    <Tooltip label={label}>
      {props.disabled || props.loading ? (
        <span tabIndex={0} className="inline-flex rounded-control">
          {button}
        </span>
      ) : (
        button
      )}
    </Tooltip>
  );
}
