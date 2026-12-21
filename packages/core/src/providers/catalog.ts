import { z } from "zod";

export const AGENT_PROVIDER_IDS = [
  "anthropic",
  "openai",
  "deepseek",
  "gemini",
  "openrouter",
  "zhipu",
  "qwen",
  "moonshot",
  "doubao",
  "perplexity",
  "modelscope",
  "custom",
] as const;

export const AgentProviderIdSchema = z.enum(AGENT_PROVIDER_IDS);
export type AgentProviderId = z.infer<typeof AgentProviderIdSchema>;

export const ProviderRegionSchema = z.union([z.literal(0), z.literal(1)]);
export type ProviderRegion = z.infer<typeof ProviderRegionSchema>;

export const ThinkingEffortSchema = z.enum(["auto", "none", "low", "medium", "high"]);
export type ThinkingEffort = z.infer<typeof ThinkingEffortSchema>;

export const OversightLevelSchema = z.enum(["strict", "checkpoint", "autopilot"]);
export type OversightLevel = z.infer<typeof OversightLevelSchema>;

export interface AgentProviderMeta {
  readonly id: AgentProviderId;
  readonly name: string;
  readonly subLabel?: string;
  readonly accent: string;
  readonly dialect: "anthropic" | "openai" | "google";
  readonly keyUrl: string;
  readonly keyUrlIntl?: string;
  readonly baseUrls?: readonly [string] | readonly [string, string];
  readonly regionLabels?: readonly [string, string];
  readonly needsBaseUrl?: true;
  readonly listsModels?: false;
  readonly recommendedModels: readonly string[];
  readonly visionGuess: (model: string) => boolean;
  readonly thinkingLevels: (model: string) => readonly Exclude<ThinkingEffort, "auto">[];
}

const lower = (value: string) => value.toLowerCase();
const standardLevels: readonly Exclude<ThinkingEffort, "auto">[] = [
  "none",
  "low",
  "medium",
  "high",
];
const toggleLevels: readonly Exclude<ThinkingEffort, "auto">[] = ["none", "high"];

export const AGENT_PROVIDERS: Record<AgentProviderId, AgentProviderMeta> = {
  anthropic: {
    id: "anthropic",
    name: "Anthropic",
    accent: "#D97757",
    dialect: "anthropic",
    keyUrl: "https://platform.claude.com/settings/keys",
    baseUrls: ["https://api.anthropic.com/v1"],
    recommendedModels: ["claude-sonnet-4-5", "claude-haiku-4-5", "claude-opus-4-1"],
    visionGuess: () => true,
    thinkingLevels: (m) =>
      /claude-(?:3-7|sonnet-4|opus-4|haiku-4)/.test(lower(m)) ? standardLevels : [],
  },
  openai: {
    id: "openai",
    name: "OpenAI",
    accent: "#10A37F",
    dialect: "openai",
    keyUrl: "https://platform.openai.com/api-keys",
    baseUrls: ["https://api.openai.com/v1"],
    recommendedModels: ["gpt-4.1-mini", "gpt-4.1", "gpt-4o-mini", "o4-mini"],
    visionGuess: (m) => /^(?:gpt-|o\d)/.test(lower(m)) && !/audio|realtime/.test(lower(m)),
    thinkingLevels: (m) => (/^(?:o[1-9]|gpt-5)/.test(lower(m)) ? standardLevels : []),
  },
  deepseek: {
    id: "deepseek",
    name: "深度求索 / DeepSeek",
    accent: "#4D6BFE",
    dialect: "openai",
    keyUrl: "https://platform.deepseek.com/api_keys",
    baseUrls: ["https://api.deepseek.com/v1"],
    recommendedModels: ["deepseek-chat", "deepseek-reasoner"],
    visionGuess: () => false,
    thinkingLevels: (m) => (/reasoner|r1/.test(lower(m)) ? toggleLevels : []),
  },
  gemini: {
    id: "gemini",
    name: "Google Gemini",
    accent: "#1A73E8",
    dialect: "google",
    keyUrl: "https://aistudio.google.com/apikey",
    baseUrls: ["https://generativelanguage.googleapis.com/v1beta"],
    recommendedModels: ["gemini-2.5-flash", "gemini-2.5-pro", "gemini-2.0-flash"],
    visionGuess: () => true,
    thinkingLevels: (m) => (/2\.5|3\.0|thinking/.test(lower(m)) ? standardLevels : []),
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    accent: "#6566F1",
    dialect: "openai",
    keyUrl: "https://openrouter.ai/keys",
    baseUrls: ["https://openrouter.ai/api/v1"],
    recommendedModels: [
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-4.1-mini",
      "google/gemini-2.5-flash",
      "deepseek/deepseek-chat",
    ],
    visionGuess: (m) => /claude|gemini|gpt-|vision|-vl|omni|pixtral/.test(lower(m)),
    thinkingLevels: (m) =>
      /claude-.*4|o[1-9]|gpt-5|2\.5|r1|reasoner|thinking/.test(lower(m)) ? standardLevels : [],
  },
  zhipu: {
    id: "zhipu",
    name: "智谱 GLM",
    accent: "#3859FF",
    dialect: "openai",
    keyUrl: "https://bigmodel.cn/usercenter/proj-mgmt/apikeys",
    keyUrlIntl: "https://z.ai/manage-apikey/apikey-list",
    baseUrls: ["https://api.z.ai/api/paas/v4", "https://open.bigmodel.cn/api/paas/v4"],
    regionLabels: ["国际站", "中国大陆"],
    recommendedModels: ["glm-4.5", "glm-4.5-air", "glm-4v-plus"],
    visionGuess: (m) => /4v|vision|vl/.test(lower(m)),
    thinkingLevels: (m) => (/4\.5|z1|thinking/.test(lower(m)) ? toggleLevels : []),
  },
  qwen: {
    id: "qwen",
    name: "阿里云百炼",
    accent: "#615CED",
    dialect: "openai",
    keyUrl: "https://bailian.console.aliyun.com/cn-beijing/model/settings/api-key",
    keyUrlIntl: "https://modelstudio.console.alibabacloud.com/ap-southeast-1/settings/api-key",
    baseUrls: [
      "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    ],
    regionLabels: ["国际站", "中国大陆"],
    recommendedModels: ["qwen-plus", "qwen-max", "qwen-vl-max", "qwq-plus"],
    visionGuess: (m) => /vl|omni/.test(lower(m)),
    thinkingLevels: (m) => (/qwen3|qwq|qvq|plus|max/.test(lower(m)) ? toggleLevels : []),
  },
  moonshot: {
    id: "moonshot",
    name: "月之暗面 / Kimi",
    accent: "#16091B",
    dialect: "openai",
    keyUrl: "https://platform.kimi.com/console/api-keys",
    keyUrlIntl: "https://platform.kimi.ai/console/api-keys",
    baseUrls: ["https://api.moonshot.ai/v1", "https://api.moonshot.cn/v1"],
    regionLabels: ["国际站", "中国大陆"],
    recommendedModels: ["kimi-k2-0711-preview", "moonshot-v1-8k", "moonshot-v1-8k-vision-preview"],
    visionGuess: (m) => /vision|vl/.test(lower(m)),
    thinkingLevels: (m) => (/thinking|k2\.5/.test(lower(m)) ? standardLevels : []),
  },
  doubao: {
    id: "doubao",
    name: "豆包 / 火山方舟",
    accent: "#4D6BFE",
    dialect: "openai",
    keyUrl: "https://console.volcengine.com/ark/region:ark+cn-beijing/apikey",
    baseUrls: ["https://ark.cn-beijing.volces.com/api/v3"],
    listsModels: false,
    recommendedModels: ["doubao-seed-1-6-250615", "doubao-1-5-pro-32k-250115"],
    visionGuess: (m) => /vision|seed-1[.-][68]|seed-2/.test(lower(m)),
    thinkingLevels: (m) => (/seed|thinking/.test(lower(m)) ? toggleLevels : []),
  },
  perplexity: {
    id: "perplexity",
    name: "Perplexity",
    accent: "#20808D",
    dialect: "openai",
    keyUrl: "https://console.perplexity.ai/project/keys",
    baseUrls: ["https://api.perplexity.ai"],
    recommendedModels: ["sonar", "sonar-pro", "sonar-reasoning"],
    visionGuess: () => false,
    thinkingLevels: (m) => (/reasoning/.test(lower(m)) ? standardLevels : []),
  },
  modelscope: {
    id: "modelscope",
    name: "魔搭社区",
    accent: "#624AFF",
    dialect: "openai",
    keyUrl: "https://modelscope.cn/my/access/token",
    baseUrls: ["https://api-inference.modelscope.cn/v1"],
    recommendedModels: ["Qwen/Qwen2.5-72B-Instruct", "deepseek-ai/DeepSeek-V3"],
    visionGuess: (m) => /vl|vision|omni/.test(lower(m)),
    thinkingLevels: (m) => (/r1|qwq|thinking|qwen3/.test(lower(m)) ? toggleLevels : []),
  },
  custom: {
    id: "custom",
    name: "自定义",
    subLabel: "兼容 OpenAI（含本地 Ollama）",
    accent: "#5F7A8A",
    dialect: "openai",
    keyUrl: "",
    needsBaseUrl: true,
    recommendedModels: [],
    visionGuess: (m) => /vl|llava|vision|omni|pixtral|claude|gemini|gpt-/.test(lower(m)),
    thinkingLevels: (m) =>
      /o[1-9]|gpt-5|r1|reasoner|thinking|qwq|qwen3|2\.5/.test(lower(m)) ? standardLevels : [],
  },
};

export const OVERSIGHT_META: Record<
  OversightLevel,
  { readonly label: string; readonly caption: string }
> = {
  strict: {
    label: "严格",
    caption: "逐项核对计划中的改动，确认后整份应用。事实库需另行确认。",
  },
  checkpoint: {
    label: "关键节点",
    caption: "先看完整计划，批准后应用到当前简历。可以恢复原句或撤回整次修改。",
  },
  autopilot: {
    label: "自动",
    caption: "直接应用到当前简历并标出改动。可以撤回到任务开始前。",
  },
};

export const THINKING_LABELS: Record<ThinkingEffort, string> = {
  auto: "自动",
  none: "关闭",
  low: "低",
  medium: "中",
  high: "高",
};

export function isRegionSplitProvider(id: AgentProviderId): boolean {
  return (AGENT_PROVIDERS[id].baseUrls?.length ?? 0) > 1;
}

export function resolveProviderBaseUrl(
  id: AgentProviderId,
  options: { region?: ProviderRegion; customEndpoint?: string } = {},
): string | undefined {
  if (id === "custom") return options.customEndpoint?.trim() || undefined;
  const urls = AGENT_PROVIDERS[id].baseUrls;
  if (!urls) return undefined;
  return urls[options.region ?? 0] ?? urls[0];
}

export function prettyModelName(modelId: string): string {
  const trimmed = modelId.trim();
  if (!trimmed) return "";
  const withoutVendor = trimmed.includes("/")
    ? trimmed.slice(trimmed.lastIndexOf("/") + 1)
    : trimmed;
  return withoutVendor.replace(/-(?:20\d{6}|\d{6})$/, "");
}
