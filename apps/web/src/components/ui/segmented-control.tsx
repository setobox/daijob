import { useId, type ReactNode } from "react";
export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onValueChange,
  disabled,
}: {
  label: string;
  options: readonly { label: string; value: T; icon?: ReactNode; disabled?: boolean }[];
  value: T;
  onValueChange: (value: T) => void;
  disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset
      aria-label={label}
      disabled={disabled}
      className="inline-flex max-w-full flex-wrap gap-1 rounded-control border border-edge bg-subtle p-1"
    >
      {options.map((option) => (
        <label key={option.value} className="relative flex-auto">
          <input
            className="peer sr-only"
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={option.disabled}
            onChange={() => onValueChange(option.value)}
          />
          <span className="flex min-h-8 items-center justify-center gap-1.5 whitespace-nowrap rounded-label border border-transparent px-2 text-sm font-medium text-muted hover:text-ink peer-checked:border-edge peer-checked:bg-panel peer-checked:text-brand-text peer-checked:shadow-low peer-focus-visible:outline-2 peer-focus-visible:outline-focus peer-disabled:opacity-55">
            {option.icon}
            {option.label}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
