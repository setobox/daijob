import { AGENT_PROVIDERS, type AgentProviderId } from "@daijob/core/schema";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "../../lib/class-name.ts";

const monograms: Record<AgentProviderId, string> = {
  anthropic: "A",
  openai: "O",
  deepseek: "D",
  gemini: "G",
  openrouter: "R",
  zhipu: "Z",
  qwen: "Q",
  moonshot: "K",
  doubao: "豆",
  perplexity: "P",
  modelscope: "魔",
  custom: "",
};

/**
 * 服务商统一圆角徽标：保持视觉轻盈、尺寸一致，无外链图标加载闪烁。
 */
export function ProviderBadge({
  providerId,
  size = "sm",
  className,
}: {
  providerId: AgentProviderId;
  size?: "sm" | "md";
  className?: string;
}) {
  const meta = AGENT_PROVIDERS[providerId];
  return (
    <span
      aria-hidden="true"
      style={{ backgroundColor: meta.accent }}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-label font-bold text-white select-none",
        size === "sm" ? "size-5 text-[11px]" : "size-6 text-xs",
        className,
      )}
    >
      {providerId === "custom" ? (
        <SlidersHorizontal className={size === "sm" ? "size-3" : "size-3.5"} />
      ) : (
        monograms[providerId]
      )}
    </span>
  );
}
