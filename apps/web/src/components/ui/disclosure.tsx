import { AnimatePresence, motion } from "motion/react";
import type { ReactNode } from "react";
import { TRANSITIONS } from "../../design/motion/index.ts";
import { cn } from "../../lib/class-name.ts";

/**
 * 平滑高度展开/收起容器：用于条件表单项、校验提示与次级说明，避免界面突然跳动。
 */
export function Disclosure({
  open,
  children,
  className,
}: {
  open: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={TRANSITIONS.disclosure}
          className={cn("overflow-hidden", className)}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
