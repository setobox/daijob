import { Monitor, Moon, Sun } from "lucide-react";
import type { Theme } from "../../app/theme.ts";
import { Page } from "../../components/empty-page.tsx";
import { SegmentedControl } from "../../components/ui/segmented-control.tsx";
import { Button } from "../../components/ui/button.tsx";
import { showComingSoon } from "../../components/ui/toast.tsx";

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
export function SettingsPage({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  return (
    <Page title="设置">
      <div className="grid max-w-208 grid-cols-1 gap-7 pt-5">
        <section aria-labelledby="appearance">
          <h2 id="appearance" className="text-base font-semibold">
            外观
          </h2>
          <div className="mt-2 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-edge py-3">
            <span id="theme-label" className="font-medium">
              主题
            </span>
            <ThemeControl theme={theme} onThemeChange={onThemeChange} />
          </div>
        </section>
        <section aria-labelledby="model">
          <h2 id="model" className="text-base font-semibold">
            模型
          </h2>
          <div className="mt-2 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-edge py-3">
            <span className="text-muted">尚未配置</span>
            <Button variant="secondary" onClick={showComingSoon}>
              配置模型
            </Button>
          </div>
        </section>
      </div>
    </Page>
  );
}
