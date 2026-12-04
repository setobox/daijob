import { Monitor, Moon, Sun } from "lucide-react";
import type { Theme } from "../../app/theme.ts";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { showComingSoon } from "../../components/ui/toast.tsx";

const choices: { value: Theme; label: string; icon: typeof Monitor }[] = [
  { value: "system", label: "跟随系统", icon: Monitor },
  { value: "light", label: "浅色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
];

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
            <fieldset
              aria-labelledby="theme-label"
              className="grid w-full max-w-80 min-w-0 grid-cols-[1.35fr_1fr_1fr] gap-1 rounded-control border border-edge bg-subtle p-1"
            >
              {choices.map(({ value, label, icon: Icon }) => (
                <label key={value} className="relative block min-w-0">
                  <input
                    className="peer sr-only"
                    type="radio"
                    name="theme"
                    value={value}
                    checked={theme === value}
                    onChange={() => onThemeChange(value)}
                  />
                  <span className="flex min-h-8 items-center justify-center gap-1.5 rounded-label border border-transparent px-1 text-sm font-medium whitespace-nowrap text-muted hover:text-ink peer-checked:border-edge peer-checked:bg-panel peer-checked:text-brand-text peer-checked:shadow-low peer-focus-visible:outline-2 peer-focus-visible:outline-offset-1 peer-focus-visible:outline-focus">
                    <Icon aria-hidden="true" className="hidden size-3.5 shrink-0 sm:block" />
                    {label}
                  </span>
                </label>
              ))}
            </fieldset>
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
