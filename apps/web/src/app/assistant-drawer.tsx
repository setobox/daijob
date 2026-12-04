import * as Dialog from "@radix-ui/react-dialog";
import { ArrowRight, Send, Sparkles, X } from "lucide-react";
import { useRef } from "react";
import { useNavigate } from "react-router";
import { EmptyState } from "../components/empty-page.tsx";
import { Button } from "../components/ui/button.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { Tooltip } from "../components/ui/tooltip.tsx";

export function AssistantDrawer() {
  const navigate = useNavigate();
  const drawer = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);

  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-30 bg-scrim md:bg-transparent" />
      <Dialog.Content
        ref={drawer}
        className="assistant-drawer fixed inset-y-0 right-0 z-40 flex w-assistant max-w-full flex-col overflow-y-auto border-l border-edge bg-panel shadow-high focus:outline-none"
        onOpenAutoFocus={(event) => {
          lastFocus.current = document.activeElement;
          event.preventDefault();
          drawer.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={(event) => {
          if (
            lastFocus.current instanceof HTMLElement &&
            lastFocus.current.isConnected &&
            lastFocus.current !== document.body
          ) {
            event.preventDefault();
            lastFocus.current.focus();
          }
        }}
      >
        <div className="flex min-h-rail shrink-0 items-center gap-3 border-b border-edge px-4">
          <Sparkles aria-hidden="true" className="size-5 text-brand-text" />
          <Dialog.Title className="mr-auto text-base font-semibold">AI 助手</Dialog.Title>
          <Kbd>Ctrl+J</Kbd>
          <Tooltip label="关闭助手">
            <Dialog.Close asChild>
              <Button variant="ghost" size="sm" className="size-8 px-0" aria-label="关闭助手">
                <X aria-hidden="true" className="size-4" />
              </Button>
            </Dialog.Close>
          </Tooltip>
        </div>
        <div className="grid flex-1 place-items-center px-6 py-8">
          <EmptyState
            icon={Sparkles}
            heading="配置模型后可用"
            description={
              <Dialog.Description>助手会自动带上当前页面的岗位或简历</Dialog.Description>
            }
            action={
              <Dialog.Close asChild>
                <Button onClick={() => void navigate("/settings")}>
                  前往设置 <ArrowRight aria-hidden="true" className="size-4" />
                </Button>
              </Dialog.Close>
            }
          />
        </div>
        <footer className="shrink-0 border-t border-edge px-4 pt-3 pb-4">
          <div className="flex items-center gap-2 rounded-panel border border-edge bg-subtle py-1 pr-1 pl-3">
            <input
              disabled
              aria-label="消息"
              placeholder="输入消息"
              className="min-w-0 flex-1 cursor-not-allowed text-sm placeholder:text-muted"
            />
            <Button
              disabled
              size="sm"
              variant="ghost"
              aria-label="发送消息"
              className="size-8 px-0"
            >
              <Send aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
