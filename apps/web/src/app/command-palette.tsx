import * as R from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { ArrowDown, ArrowUp, CornerDownLeft, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Kbd } from "../components/ui/kbd.tsx";
import { getCommands, readRecent, remember } from "./commands.ts";
import type { Theme } from "./theme.ts";
export function CommandPalette({
  open,
  onOpenChange,
  openAssistant,
  openImport,
  selectTheme,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  openAssistant: () => void;
  openImport: () => void;
  selectTheme: (value: Theme) => void;
}) {
  const navigate = useNavigate();
  const [recent, setRecent] = useState(readRecent);
  const previous = useRef<Element | null>(null);
  const pending = useRef<(() => void) | null>(null);
  const commands = getCommands(
    (path) => void navigate(path),
    selectTheme,
    openAssistant,
    openImport,
  );
  const groups = new Map<string, typeof commands>();
  for (const id of recent) {
    const item = commands.find((command) => command.id === id);
    if (item) groups.set("最近使用", [...(groups.get("最近使用") ?? []), item]);
  }
  for (const item of commands) {
    if (!recent.includes(item.id))
      groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  }
  return (
    <R.Root open={open} onOpenChange={onOpenChange}>
      <R.Portal>
        <R.Overlay className="ui-overlay" />
        <R.Content
          aria-describedby={undefined}
          className="fixed top-[min(8dvh,5rem)] left-1/2 z-40 w-[min(36rem,92vw)] -translate-x-1/2 overflow-hidden rounded-panel border border-edge bg-panel shadow-high"
          onOpenAutoFocus={() => {
            previous.current = document.activeElement;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (previous.current instanceof HTMLElement && previous.current.isConnected)
              previous.current.focus();
            const run = pending.current;
            pending.current = null;
            run?.();
          }}
        >
          <R.Title className="sr-only">命令面板</R.Title>
          <Command
            label="搜索命令"
            loop
            onKeyDownCapture={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) event.stopPropagation();
            }}
          >
            <div className="flex items-center gap-3 border-b border-edge px-4 py-3">
              <Search className="size-5 text-brand-text" />
              <Command.Input
                placeholder="搜索页面或操作…"
                className="min-h-8 min-w-0 flex-1 appearance-none border-0 bg-transparent px-1 text-base placeholder:text-muted focus:outline-none"
              />
              <R.Close aria-label="关闭命令面板" className="rounded-label">
                <span className="hidden md:inline">
                  <Kbd>Esc</Kbd>
                </span>
                <X aria-hidden="true" className="size-5 md:hidden" />
              </R.Close>
            </div>
            <Command.List className="max-h-[min(84dvh-6rem,39rem)] overflow-y-auto p-2 [scrollbar-width:thin]">
              <Command.Empty className="p-6 text-center text-muted">
                没有匹配的命令，试试页面名称或拼音首字母。
              </Command.Empty>
              {Array.from(groups, ([group, items]) => (
                <Command.Group
                  key={group}
                  heading={group}
                  className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted"
                >
                  {items.map(({ id, title, keywords, shortcut, icon: Icon, run }) => (
                    <Command.Item
                      key={id}
                      value={id}
                      keywords={[title, group, ...keywords]}
                      className="ui-option gap-3"
                      onSelect={() => {
                        setRecent(remember(id, recent));
                        pending.current = run;
                        onOpenChange(false);
                      }}
                    >
                      <Icon className="size-4 shrink-0" strokeWidth={1.7} />
                      {title}
                      {shortcut && (
                        <span className="ml-auto hidden md:inline">
                          <Kbd>{shortcut}</Kbd>
                        </span>
                      )}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
            <footer className="hidden md:flex items-center gap-4 border-t border-edge bg-canvas px-4 py-2 text-xs text-muted">
              <span className="flex items-center gap-1">
                <Kbd>
                  <ArrowUp className="size-3" />
                </Kbd>
                <Kbd>
                  <ArrowDown className="size-3" />
                </Kbd>{" "}
                选择
              </span>
              <span className="flex items-center gap-1">
                <Kbd>
                  <CornerDownLeft className="size-3" />
                </Kbd>{" "}
                执行
              </span>
            </footer>
          </Command>
        </R.Content>
      </R.Portal>
    </R.Root>
  );
}
