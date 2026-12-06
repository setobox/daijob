import { Layers3, Search } from "lucide-react";
import { useEffect } from "react";
import type { Theme } from "../../app/theme.ts";
import { ThemeControl } from "../settings/theme-control.tsx";
import { Button } from "../../components/ui/button.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { ActionSamples } from "./action-samples.tsx";
import { FormSamples } from "./form-samples.tsx";
import { SurfaceSamples } from "./surface-samples.tsx";
const sections = [
  ["actions", "操作与状态"],
  ["forms", "表单与选择"],
  ["surfaces", "浮层与反馈"],
];
export default function DesignPage({
  theme,
  onThemeChange,
  openCommands,
  openAssistant,
}: {
  theme: Theme;
  onThemeChange: (value: Theme) => void;
  openCommands: () => void;
  openAssistant: () => void;
}) {
  useEffect(() => {
    document.title = "设计系统 · Daijob";
  }, []);
  return (
    <div className="mx-auto max-w-6xl pb-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-edge py-5">
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-control bg-brand-soft text-brand-text">
            <Layers3 className="size-5" />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">设计系统</h1>
        </div>
        <ThemeControl theme={theme} onThemeChange={onThemeChange} />
      </header>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-edge py-2">
        <nav aria-label="组件分区" className="flex flex-wrap gap-1">
          {sections.map(([id, label]) => (
            <a
              key={id}
              href={`#${id}`}
              className="rounded-label px-2 py-1.5 text-sm text-muted hover:bg-subtle hover:text-ink"
            >
              {label}
            </a>
          ))}
        </nav>
        <Button size="sm" variant="ghost" onClick={openCommands}>
          <Search className="size-3.5" />
          搜索 / 命令 <Kbd>Ctrl+K</Kbd>
        </Button>
      </div>
      <ActionSamples />
      <FormSamples />
      <SurfaceSamples openAssistant={openAssistant} />
    </div>
  );
}
