import { motion } from "motion/react";
import { TRANSITIONS } from "../../design/motion/index.ts";
import { cn } from "../../lib/class-name.ts";

/**
 * 离散档位步进滑块：支持点击刻度与方向键调节，滑块圆点使用统一弹簧曲线落位。
 */
export function StepSlider<T extends string>({
  label,
  options,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onValueChange: (value: T) => void;
  disabled?: boolean;
}) {
  const index = Math.max(
    0,
    options.findIndex((item) => item.value === value),
  );
  const maxIndex = Math.max(1, options.length - 1);
  const percent = (index / maxIndex) * 100;

  return (
    <div className={cn("grid gap-2", disabled && "pointer-events-none opacity-55")}>
      <div className="relative flex h-6 items-center">
        <div className="h-1.5 w-full rounded-full bg-track" />
        <motion.div
          aria-hidden="true"
          className="absolute left-0 h-1.5 rounded-full bg-brand"
          animate={{ width: `${percent}%` }}
          transition={TRANSITIONS.segment}
        />
        <input
          type="range"
          aria-label={label}
          aria-valuetext={options[index]?.label ?? ""}
          min={0}
          max={maxIndex}
          step={1}
          value={index}
          disabled={disabled}
          onChange={(event) => {
            const next = options[Number(event.target.value)];
            if (next) onValueChange(next.value);
          }}
          className="absolute inset-0 z-10 m-0 h-full w-full cursor-pointer opacity-0"
        />
        <motion.span
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-brand bg-panel"
          animate={{ left: `${percent}%` }}
          transition={TRANSITIONS.segment}
        />
      </div>
      <div className="flex justify-between text-xs text-muted">
        {options.map((option, optionIndex) => (
          <button
            key={option.value}
            type="button"
            disabled={disabled}
            onClick={() => onValueChange(option.value)}
            className={cn(
              "rounded-label px-1 py-0.5 transition-colors hover:text-ink",
              optionIndex === index && "font-medium text-brand-text",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}
