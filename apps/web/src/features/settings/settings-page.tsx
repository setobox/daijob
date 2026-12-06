import { useSearchParams } from "react-router";
import { z } from "zod";
import type { Theme } from "../../app/theme.ts";
import { Page } from "../../components/empty-page.tsx";
import { ProviderSettings } from "./provider-settings.tsx";
import { ThemeControl } from "./theme-control.tsx";

export function SettingsPage({
  theme,
  onThemeChange,
}: {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
}) {
  const [params] = useSearchParams();
  const importId = z.uuid().safeParse(params.get("import"));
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
          <ProviderSettings key={importId.data ?? "global"} returnTo={importId.data} />
        </section>
      </div>
    </Page>
  );
}
