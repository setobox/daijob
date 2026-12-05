import type { ComponentPropsWithRef } from "react";
import { cn } from "../../lib/class-name.ts";
export function Input({ className, ...props }: ComponentPropsWithRef<"input">) {
  return <input {...props} className={cn("ui-control", className)} />;
}
