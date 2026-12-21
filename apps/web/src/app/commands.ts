import { BookOpen, History, Monitor, Moon, Plus, MessageSquare, Sun, Upload } from "lucide-react";
import { readPreference, writePreference } from "../lib/preferences.ts";
import { destinations } from "./destinations.ts";
import type { Theme } from "./theme.ts";

const aliases: Record<string, string[]> = {
  "/facts": ["ssk", "sjk", "shishiku", "dangan"],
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
      run: () => navigate("/jobs?new=1"),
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
      id: "docs",
      title: "使用手册",
      icon: BookOpen,
      group: "帮助",
      keywords: ["帮助", "文档", "docs", "help"],
      shortcut: "",
      run: () => window.location.assign("/docs/index.html"),
    },
    {
      id: "changelog",
      title: "更新记录",
      icon: History,
      group: "帮助",
      keywords: ["更新日志", "版本", "changelog"],
      shortcut: "",
      run: () => window.location.assign("/docs/changelog.html"),
    },
    {
      id: "assistant",
      title: "打开 AI 助手",
      icon: MessageSquare,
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
