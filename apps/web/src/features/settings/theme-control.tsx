import { Monitor, Moon, Sun } from "lucide-react";
import type { Theme } from "../../app/theme.ts";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";

const choices: { value: Theme; label: string; icon: typeof Monitor }[] = [
  { value: "system", label: "跟随系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];

export function ThemeControl({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (value: Theme) => void;
}) {
  return (
    <SegmentedControl
      label="主题"
      options={choices.map(({ value, label, icon: Icon }) => ({
        value,
        label,
        icon: <Icon aria-hidden="true" className="size-3.5 shrink-0" />,
      }))}
      value={theme}
      onValueChange={onThemeChange}
    />
  );
}
