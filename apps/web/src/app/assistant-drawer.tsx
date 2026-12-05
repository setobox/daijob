import { SheetContent, SheetTitle, SheetClose, SheetDescription } from "../components/ui/sheet.tsx";
import { ArrowRight, Send, Sparkles, X } from "lucide-react";

import { useNavigate } from "react-router";
import { EmptyState } from "../components/ui/empty-state.tsx";
import { Button } from "../components/ui/button.tsx";
import { IconButton } from "../components/ui/icon-button.tsx";
import { Kbd } from "../components/ui/kbd.tsx";
import { Tooltip } from "../components/ui/tooltip.tsx";

export function AssistantDrawer() {
  const navigate = useNavigate();
  return (
    <SheetContent>
      <div className="flex min-h-rail shrink-0 items-center gap-3 border-b border-edge px-4">
        <Sparkles aria-hidden="true" className="size-5 text-brand-text" />
        <SheetTitle className="mr-auto text-base font-semibold">AI 助手</SheetTitle>
        <Kbd>Ctrl+J</Kbd>
        <Tooltip label="关闭助手">
          <SheetClose asChild>
            <Button variant="ghost" size="sm" className="size-8 px-0" aria-label="关闭助手">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </SheetClose>
        </Tooltip>
      </div>
      <div className="grid flex-1 place-items-center px-6 py-8">
        <EmptyState
          icon={Sparkles}
          heading="配置模型后可用"
          description={<SheetDescription>助手会自动带上当前页面的岗位或简历</SheetDescription>}
          action={
            <SheetClose asChild>
              <Button onClick={() => void navigate("/settings")}>
                前往设置 <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
            </SheetClose>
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
          <IconButton aria-label="发送消息" disabled size="icon-sm">
            <Send className="size-4" />
          </IconButton>
        </div>
      </footer>
    </SheetContent>
  );
}
