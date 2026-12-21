import { useEffect, useState } from "react";
import { SheetTrigger } from "../components/ui/sheet.tsx";
import type { QueryStatus } from "@tanstack/react-query";
import {
  FileCheck,
  FileWarning,
  PanelLeftClose,
  PanelLeftOpen,
  Command,
  MessageSquare,
} from "lucide-react";
import type { ImportProgress } from "@daijob/core/schema";
import { Spinner } from "../components/ui/spinner.tsx";
import { NavLink } from "react-router";
import { Button } from "../components/ui/button.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { Tooltip } from "../components/ui/tooltip.tsx";
import { cn } from "../lib/class-name.ts";
import { primaryDestinations, settingsDestination } from "./destinations.ts";

const serviceStatuses = {
  pending: { label: "正在检测本地服务", dot: "bg-muted" },
  success: { label: "本地服务已连接", dot: "bg-brand-accent" },
  error: { label: "本地服务未连接", dot: "bg-warning" },
};

export function Sidebar({
  isExpanded: expanded,
  onToggle,
  serviceStatus,
  openCommands,
  importTask,
  openImport,
  agentReady = false,
}: {
  isExpanded: boolean;
  onToggle: () => void;
  serviceStatus: QueryStatus;
  openCommands: () => void;
  importTask?: ImportProgress;
  openImport?: () => void;
  agentReady?: boolean;
}) {
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const refresh = () => setCompact(media.matches);
    media.addEventListener("change", refresh);
    return () => media.removeEventListener("change", refresh);
  }, []);
  const isExpanded = expanded && !compact;
  const toggleLabel = isExpanded ? "收起侧栏" : "展开侧栏";
  const ToggleIcon = isExpanded ? PanelLeftClose : PanelLeftOpen;
  const { label: statusLabel, dot } = serviceStatuses[serviceStatus];
  const SettingsIcon = settingsDestination.icon;
  const importLabel =
    importTask?.status === "running"
      ? "正在导入简历"
      : importTask?.status === "ready"
        ? "查看导入结果"
        : "查看导入任务";

  const status = (
    <div
      role="status"
      tabIndex={isExpanded ? undefined : 0}
      className={cn(
        "flex min-h-8 items-center gap-3 rounded-control text-xs text-muted outline-offset-[-2px]",
        isExpanded ? "px-3" : "justify-center",
      )}
    >
      <span aria-hidden="true" className="grid size-5 shrink-0 place-items-center">
        <span className={cn("size-2 rounded-full", dot)} />
      </span>
      <span className={isExpanded ? undefined : "sr-only"}>{statusLabel}</span>
    </div>
  );

  const settingsLink = (
    <NavLink
      to={settingsDestination.to}
      end
      aria-label={settingsDestination.title}
      className={cn(
        "relative flex min-h-10 items-center gap-3 rounded-control text-sm font-medium text-muted outline-offset-[-2px] transition-colors hover:bg-subtle hover:text-ink",
        "aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand-text",
        isExpanded ? "px-3" : "justify-center",
      )}
    >
      <SettingsIcon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
      {isExpanded ? settingsDestination.title : <span className="md:hidden">设置</span>}
    </NavLink>
  );

  return (
    <div
      className={cn("app-rail shrink-0 bg-panel", isExpanded ? "md:w-rail-expanded" : "md:w-rail")}
    >
      <aside
        className={cn(
          "sticky top-0 flex border-edge bg-panel px-2 md:h-dvh md:flex-col md:overflow-y-auto md:border-r",
          isExpanded
            ? "expanded-rail h-dvh w-rail-expanded flex-col overflow-y-auto"
            : "compact-rail md:w-rail",
        )}
      >
        <div
          className={cn(
            "rail-brand flex min-h-rail items-center border-b border-edge",
            isExpanded ? "px-3" : "justify-center",
          )}
        >
          <span
            role="img"
            aria-label="Daijob"
            className="inline-flex items-center gap-2 leading-none select-none"
          >
            <img src="/daijob.svg" alt="" className="size-7" />
            {isExpanded && <span className="text-xl font-bold tracking-tight">Daijob</span>}
          </span>
        </div>

        <Tooltip
          label={
            <>
              命令面板 <Kbd>Ctrl+K</Kbd>
            </>
          }
        >
          <Button
            variant="ghost"
            aria-label="命令面板"
            aria-keyshortcuts="Control+K"
            className={cn(
              "mt-3 min-h-10 outline-offset-[-2px]",
              isExpanded ? "justify-start px-3" : "px-0",
            )}
            onClick={openCommands}
          >
            <Command className="size-5 shrink-0" />
            {!isExpanded && <span className="md:hidden">命令</span>}
            {isExpanded && (
              <>
                命令面板{" "}
                <span className="ml-auto">
                  <Kbd>Ctrl+K</Kbd>
                </span>
              </>
            )}
          </Button>
        </Tooltip>

        <nav aria-label="主导航" className="grid gap-1.5 pt-4">
          {primaryDestinations.map(({ to, title, icon: Icon, key }) => {
            const link = (
              <NavLink
                to={to}
                aria-label={title}
                className={cn(
                  "relative flex min-h-10 items-center gap-3 rounded-control text-sm font-medium text-muted outline-offset-[-2px] transition-colors hover:bg-subtle hover:text-ink",
                  "aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand-text aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-2 aria-[current=page]:before:left-0 aria-[current=page]:before:w-0.5 aria-[current=page]:before:rounded-label aria-[current=page]:before:bg-brand",
                  isExpanded ? "px-3" : "justify-center",
                )}
              >
                <Icon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
                {isExpanded ? title : <span className="md:hidden">{title}</span>}
              </NavLink>
            );

            return isExpanded ? (
              <div key={to}>{link}</div>
            ) : (
              <Tooltip
                key={to}
                label={
                  <>
                    {title} <Kbd>G {key.toUpperCase()}</Kbd>
                  </>
                }
              >
                {link}
              </Tooltip>
            );
          })}
        </nav>

        <div className="rail-tools mt-auto grid gap-1 pt-4 pb-2">
          {importTask && (
            <Tooltip label={importLabel}>
              <Button
                variant="ghost"
                aria-label={importLabel}
                className={cn("min-h-10 text-brand-text", isExpanded ? "justify-start" : "px-0")}
                onClick={openImport}
              >
                {importTask.status === "running" ? (
                  <Spinner />
                ) : importTask.status === "ready" ? (
                  <FileCheck className="size-5" />
                ) : (
                  <FileWarning className="size-5" />
                )}
                {isExpanded ? importLabel : <span className="md:hidden">导入</span>}
              </Button>
            </Tooltip>
          )}
          <div className="rail-options grid gap-1 border-t border-edge pt-2">
            <Tooltip
              label={
                <>
                  AI 助手 <Kbd>Ctrl+J</Kbd>
                </>
              }
            >
              <SheetTrigger asChild>
                <Button
                  variant="ghost"
                  aria-label="AI 助手"
                  aria-keyshortcuts="Control+J"
                  className={cn(
                    "min-h-10 outline-offset-[-2px]",
                    isExpanded ? "w-full justify-start gap-3 px-3" : "w-full px-0",
                  )}
                >
                  <span className="relative inline-flex shrink-0">
                    <MessageSquare aria-hidden="true" className="size-5" />
                    {agentReady && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-brand-accent ring-2 ring-panel"
                      />
                    )}
                  </span>
                  {!isExpanded && <span className="md:hidden">助手</span>}
                  {isExpanded && (
                    <>
                      AI 助手{" "}
                      <span className="ml-auto">
                        <Kbd>Ctrl+J</Kbd>
                      </span>
                    </>
                  )}
                </Button>
              </SheetTrigger>
            </Tooltip>
            {isExpanded ? (
              settingsLink
            ) : (
              <Tooltip
                label={
                  <>
                    设置 <Kbd>G S</Kbd>
                  </>
                }
              >
                {settingsLink}
              </Tooltip>
            )}
            {!compact && (
              <Tooltip label={toggleLabel}>
                <Button
                  variant="ghost"
                  aria-label={toggleLabel}
                  aria-expanded={isExpanded}
                  onClick={onToggle}
                  className={cn(
                    "min-h-10 outline-offset-[-2px]",
                    isExpanded ? "justify-start gap-3 px-3" : "px-0",
                  )}
                >
                  <ToggleIcon aria-hidden="true" className="size-5 shrink-0" strokeWidth={1.75} />
                  {isExpanded && toggleLabel}
                </Button>
              </Tooltip>
            )}
          </div>
          {compact ? (
            <span className="sr-only" role="status">
              {statusLabel}
            </span>
          ) : isExpanded ? (
            status
          ) : (
            <Tooltip label={statusLabel}>{status}</Tooltip>
          )}
        </div>
      </aside>
    </div>
  );
}
