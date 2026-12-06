import { Monitor, Moon, Plus, Sparkles, Sun, Upload } from "lucide-react";
import { destinations } from "./destinations.ts";
import type { Theme } from "./theme.ts";
import { showComingSoon } from "../components/ui/toast.tsx";
import { readPreference, writePreference } from "../lib/preferences.ts";
const aliases: Record<string, string[]> = {
  "/": ["gzt", "gongzuotai"],
  "/facts": ["ssk", "sjk", "shishiku"],
  "/jobs": ["gw", "gangwei"],
  "/resumes": ["jl", "jianli"],
  "/settings": ["sz", "shezhi"],
};
export function getCommands(
  navigate: (path: string) => void,
  selectTheme: (theme: Theme) => void,
  openAssistant: () => void,
  openImport: () => void,
) {
  return [
    ...destinations.map(({ to, title, icon, key }) => ({
      id: to,
      title,
      icon,
      group: "跳转页面",
      keywords: aliases[to] ?? [],
      shortcut: "G " + key.toUpperCase(),
      run: () => navigate(to),
    })),
    {
      id: "job-add",
      title: "添加岗位",
      icon: Plus,
      group: "常用操作",
      keywords: ["tjgw", "tianjiagangwei"],
      shortcut: "",
      run: showComingSoon,
    },
    {
      id: "import",
      title: "导入旧简历",
      icon: Upload,
      group: "常用操作",
      keywords: ["drjjl", "daorujiujianli"],
      shortcut: "",
      run: openImport,
    },
    {
      id: "assistant",
      title: "打开 AI 助手",
      icon: Sparkles,
      group: "常用操作",
      keywords: ["dkzs", "aizs", "zhushou"],
      shortcut: "Ctrl+J",
      run: openAssistant,
    },
    ...(
      [
        { id: "system", title: "跟随系统", icon: Monitor, keywords: ["gsxt"] },
        { id: "light", title: "浅色主题", icon: Sun, keywords: ["qszt"] },
        { id: "dark", title: "深色主题", icon: Moon, keywords: ["sszt"] },
      ] satisfies { id: Theme; title: string; icon: typeof Sun; keywords: string[] }[]
    ).map((item) => ({
      ...item,
      group: "切换主题",
      shortcut: "",
      run: () => selectTheme(item.id),
    })),
  ];
}
const historyKey = "daijob.recent-commands";
export function readRecent(): string[] {
  try {
    const raw: unknown = JSON.parse(readPreference(historyKey) ?? "[]");
    return Array.isArray(raw)
      ? raw.filter((id): id is string => typeof id === "string").slice(0, 5)
      : [];
  } catch {
    return [];
  }
}
export function remember(id: string, recent: string[]) {
  const next = [id, ...recent.filter((other) => other !== id)].slice(0, 5);
  writePreference(historyKey, JSON.stringify(next));
  return next;
}
