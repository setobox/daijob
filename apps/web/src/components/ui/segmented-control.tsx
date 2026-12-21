import { motion } from "motion/react";
import { useId, type ReactNode } from "react";
import { TRANSITIONS } from "../../design/motion/index.ts";
import { cn } from "../../lib/class-name.ts";

/**
 * 带滑动指示底板的分段控制器：
 * 切换选项时底板使用统一弹簧曲线平顺滑行，无回弹过冲，窗口缩放保持对齐。
 */
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onValueChange,
  disabled,
  className,
}: {
  label: string;
  options: readonly { label: string; value: T; icon?: ReactNode; disabled?: boolean }[];
  value: T;
  onValueChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  const name = useId();
  const plateId = `segment-plate-${name}`;
  return (
    <fieldset
      aria-label={label}
      disabled={disabled}
      className={cn(
        "inline-flex max-w-full flex-wrap gap-1 rounded-control bg-track p-1",
        className,
      )}
    >
      {options.map((option) => {
        const isSelected = value === option.value;
        return (
          <label key={option.value} className="relative flex-auto">
            <input
              className="peer sr-only"
              type="radio"
              name={name}
              value={option.value}
              checked={isSelected}
              disabled={option.disabled}
              onChange={() => onValueChange(option.value)}
            />
            {isSelected && (
              <motion.span
                layoutId={plateId}
                aria-hidden="true"
                transition={TRANSITIONS.segment}
                className="pointer-events-none absolute inset-0 rounded-label border border-control-edge bg-panel"
              />
            )}
            <span
              className={cn(
                "relative z-10 flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-label px-2.5 text-sm font-medium transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-focus peer-disabled:opacity-50",
                isSelected ? "text-brand-text" : "text-muted hover:text-ink",
              )}
            >
              {option.icon}
              {option.label}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
