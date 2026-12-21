import { AGENT_PROVIDERS, OVERSIGHT_META, type AgentChatMessage } from "@daijob/core/schema";
import { ArrowUp, Settings2, Sparkles, Square, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useLocation } from "react-router";
import { Button } from "../components/ui/button.tsx";
import { SheetClose, SheetContent, SheetTitle } from "../components/ui/sheet.tsx";
import { Textarea } from "../components/ui/textarea.tsx";
import { Tooltip } from "../components/ui/tooltip.tsx";
import { useAgentConnection } from "../features/agent/agent-api.ts";
import { AgentConnection } from "../features/agent/agent-connection.tsx";
import { ProviderBadge } from "../features/agent/provider-badge.tsx";
import { cn } from "../lib/class-name.ts";

const streamEvent = z.object({
  type: z.string(),
  text: z.string().optional(),
  message: z.string().optional(),
});

function resolvePageContext(pathname: string): "facts" | "jobs" | "resumes" | "settings" {
  if (pathname.startsWith("/jobs")) return "jobs";
  if (pathname.startsWith("/resumes")) return "resumes";
  if (pathname.startsWith("/settings")) return "settings";
  return "facts";
}

export function AssistantDrawer() {
  const { data: connection } = useAgentConnection();
  const location = useLocation();
  const [showConfig, setShowConfig] = useState(false);
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [isStreaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, isStreaming]);

  const isConnected = Boolean(connection?.connected);
  const showSetupOrManage = !isConnected || showConfig;

  async function sendMessage() {
    const content = draft.trim();
    if (!content || isStreaming || !isConnected) return;
    setError("");
    const nextHistory: AgentChatMessage[] = [...messages, { role: "user", content }];
    setMessages([...nextHistory, { role: "assistant", content: "" }]);
    setDraft("");
    setStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextHistory,
          context: { page: resolvePageContext(location.pathname) },
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error("请求智能体失败，请检查配置或网络。");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const frame of parts) {
          const dataLine = frame
            .split("\n")
            .find((line) => line.startsWith("data:"))
            ?.slice(5)
            .trim();
          if (!dataLine) continue;
          const event = streamEvent.parse(JSON.parse(dataLine));
          if (event.type === "delta" && event.text) {
            setMessages((prev) => {
              const copy = [...prev];
              const last = copy[copy.length - 1];
              if (last && last.role === "assistant") {
                copy[copy.length - 1] = { ...last, content: last.content + event.text };
              }
              return copy;
            });
          } else if (event.type === "error" && event.message) {
            setError(event.message);
          }
        }
      }
    } catch (cause: unknown) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "连接中断，请重试。");
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  }

  return (
    <SheetContent
      aria-label="AI 助手"
      className="assistant-drawer fixed inset-y-0 right-0 z-40 flex w-[min(var(--assistant),100vw)] flex-col border-l border-edge bg-panel shadow-high"
    >
      <div className="flex min-h-rail items-center justify-between gap-2 border-b border-edge px-4">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles aria-hidden="true" className="size-4 shrink-0 text-brand-text" />
          <SheetTitle className="truncate text-sm font-semibold">AI 助手</SheetTitle>
          {isConnected && connection?.activeProvider && !showConfig && (
            <span className="inline-flex min-w-0 items-center gap-1.5 rounded-label bg-subtle px-2 py-0.5 text-[11px] text-muted">
              <ProviderBadge
                providerId={connection.activeProvider}
                className="size-3.5 text-[9px]"
              />
              <span className="truncate">
                {connection.model || AGENT_PROVIDERS[connection.activeProvider].name}
              </span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {isConnected && messages.length > 0 && !showConfig && (
            <Tooltip label="清空当前对话">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="清空当前对话"
                onClick={() => {
                  abortRef.current?.abort();
                  setMessages([]);
                  setError("");
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            </Tooltip>
          )}
          {isConnected && (
            <Tooltip label={showConfig ? "返回对话" : "智能体设置"}>
              <Button
                variant={showConfig ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label={showConfig ? "返回对话" : "智能体设置"}
                onClick={() => setShowConfig((prev) => !prev)}
              >
                <Settings2 className="size-4" />
              </Button>
            </Tooltip>
          )}
          <SheetClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label="关闭助手">
              <X aria-hidden="true" className="size-4" />
            </Button>
          </SheetClose>
        </div>
      </div>

      {showSetupOrManage ? (
        <div className="flex-1 overflow-y-auto p-4">
          <AgentConnection onConnected={() => setShowConfig(false)} />
        </div>
      ) : (
        <>
          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-4">
            {messages.length === 0 ? (
              <div className="grid gap-3 pt-4">
                <p className="text-sm font-medium text-ink">基于你本机的职业事实协助分析</p>
                <p className="text-xs leading-relaxed text-muted">
                  当前监督方式：
                  <span className="font-medium text-ink">
                    {OVERSIGHT_META[connection?.oversight ?? "checkpoint"].label}
                  </span>
                  。对话中附带的职业事实会排除电话和邮箱字段。请留意消息正文中的个人信息。
                </p>
                <div className="grid gap-1.5 pt-1">
                  {[
                    "帮我梳理当前事实库里最亮眼的 3 段项目成果",
                    "看看我的技能列表还有哪些缺少项目实战支撑",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => setDraft(prompt)}
                      className="rounded-control border border-edge bg-subtle/60 px-3 py-2 text-left text-xs text-ink transition-colors hover:bg-subtle"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((item, idx) => (
                <div
                  key={idx}
                  className={cn(
                    "rounded-panel px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap",
                    item.role === "user"
                      ? "ml-6 bg-brand-soft text-ink"
                      : "mr-2 border border-edge bg-subtle/50 text-ink",
                  )}
                >
                  {item.content || (isStreaming && idx === messages.length - 1 ? "正在思考…" : "")}
                </div>
              ))
            )}
            {error && (
              <p
                role="alert"
                className="rounded-control bg-danger-soft px-3 py-2 text-xs text-danger"
              >
                {error}
              </p>
            )}
          </div>

          <form
            className="border-t border-edge p-3"
            onSubmit={(event) => {
              event.preventDefault();
              void sendMessage();
            }}
          >
            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                aria-label="消息"
                placeholder="输入问题，Enter 发送，Shift+Enter 换行…"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage();
                  }
                }}
              />
              {isStreaming ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="停止生成"
                  onClick={() => abortRef.current?.abort()}
                >
                  <Square className="size-4" />
                </Button>
              ) : (
                <Button type="submit" size="icon" aria-label="发送消息" disabled={!draft.trim()}>
                  <ArrowUp className="size-4" />
                </Button>
              )}
            </div>
          </form>
        </>
      )}
    </SheetContent>
  );
}
