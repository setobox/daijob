import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  AGENT_PROVIDERS,
  redactSecrets,
  resolveProviderBaseUrl,
  type AgentChatMessage,
  type ConfirmedFact,
  type Job,
} from "@daijob/core";
import { streamText } from "ai";
import { z } from "zod";
import type { AgentSettingsStore } from "./agent-store.ts";

const AnthropicDeltaSchema = z.object({
  type: z.literal("content_block_delta"),
  delta: z.object({
    type: z.literal("text_delta"),
    text: z.string(),
  }),
});

function buildContextPrompt(options: {
  page?: string;
  facts: ConfirmedFact[];
  job?: Job | null;
  includeContacts: boolean;
}): string {
  const lines: string[] = [
    "你是 Daijob 本地优先求职副驾。",
    "规则：",
    "1. 绝不编造用户没有的经历或数据；缺少事实依据时直接指出并追问。",
    "2. 用简洁、克制、专业的中文回答，不使用营销口号。",
    "3. 当用户讨论岗位或简历优化时，优先引用下方已确认的职业事实。",
  ];

  if (options.page) {
    lines.push(`当前页面：${options.page}`);
  }

  if (options.job) {
    lines.push(`当前岗位：${options.job.name}`);
    if (options.job.jd?.text) {
      lines.push(`岗位描述摘录：\n${options.job.jd.text.slice(0, 1500)}`);
    }
  }

  const activeFacts = options.facts.filter((fact) => {
    if (fact.status !== "active") return false;
    if (
      !options.includeContacts &&
      fact.content.type === "personal" &&
      (fact.content.field === "email" || fact.content.field === "phone")
    ) {
      return false;
    }
    return true;
  });

  if (activeFacts.length > 0) {
    lines.push("已确认职业事实（供参考）：");
    for (const fact of activeFacts.slice(0, 30)) {
      lines.push(`- ${JSON.stringify(fact.content)}`);
    }
  }

  return lines.join("\n");
}

async function* streamAnthropic(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  system: string;
  messages: AgentChatMessage[];
  signal: AbortSignal;
}): AsyncGenerator<{ type: "delta"; text: string } | { type: "error"; message: string }> {
  const response = await fetch(`${params.baseUrl.replace(/\/$/, "")}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: params.model,
      max_tokens: 2048,
      stream: true,
      system: params.system,
      messages: params.messages,
    }),
    signal: params.signal,
  });

  if (!response.ok || !response.body) {
    const text = await response.text().catch(() => "");
    yield {
      type: "error",
      message: redactSecrets(
        text || `Anthropic 请求失败（HTTP ${response.status}）`,
        params.apiKey,
      ),
    };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const dataLine = frame
        .split("\n")
        .find((line) => line.startsWith("data:"))
        ?.slice(5)
        .trim();
      if (!dataLine) continue;
      try {
        const parsed = AnthropicDeltaSchema.safeParse(JSON.parse(dataLine));
        if (parsed.success && parsed.data.delta.text) {
          yield { type: "delta", text: parsed.data.delta.text };
        }
      } catch {
        // 忽略非 JSON 心跳帧
      }
    }
  }
}

export async function generatePlainText(params: {
  agentStore: AgentSettingsStore;
  system: string;
  prompt: string;
  signal: AbortSignal;
}): Promise<string> {
  let output = "";
  for await (const event of streamAssistantReply({
    agentStore: params.agentStore,
    messages: [{ role: "user", content: `${params.system}\n\n${params.prompt}` }],
    facts: [],
    signal: params.signal,
  })) {
    if (event.type === "error") throw new Error(event.message);
    output += event.text;
  }
  return output;
}

export async function* streamAssistantReply(params: {
  agentStore: AgentSettingsStore;
  messages: AgentChatMessage[];
  facts: ConfirmedFact[];
  page?: string | undefined;
  job?: Job | null | undefined;
  signal: AbortSignal;
}): AsyncGenerator<{ type: "delta"; text: string } | { type: "error"; message: string }> {
  const view = params.agentStore.getView();
  if (!view.connected || !view.activeProvider || !view.model) {
    yield { type: "error", message: "请先在「设置 → AI 助手」里连接模型。" };
    return;
  }

  const providerId = view.activeProvider;
  const meta = AGENT_PROVIDERS[providerId];
  const secret = params.agentStore.vault.resolveSecret(providerId);
  const rawBaseUrl = resolveProviderBaseUrl(providerId, {
    region: view.region,
    customEndpoint: view.customEndpoint,
  });

  const system = buildContextPrompt({
    ...(params.page && { page: params.page }),
    facts: view.sendingScope === "conversation" ? [] : params.facts,
    ...(params.job !== undefined && { job: params.job }),
    includeContacts: false,
  });

  try {
    if (meta.dialect === "anthropic") {
      if (!secret) {
        yield { type: "error", message: "未找到 Anthropic 密钥，请重新连接。" };
        return;
      }
      for await (const item of streamAnthropic({
        baseUrl: rawBaseUrl ?? "https://api.anthropic.com/v1",
        apiKey: secret,
        model: view.model,
        system,
        messages: params.messages,
        signal: params.signal,
      })) {
        yield item;
      }
      params.agentStore.incrementChatCount();
      return;
    }

    const baseURL =
      providerId === "gemini"
        ? "https://generativelanguage.googleapis.com/v1beta/openai"
        : (rawBaseUrl ?? "https://api.openai.com/v1");

    const provider = createOpenAICompatible({
      name: providerId,
      baseURL,
      ...(secret && { apiKey: secret }),
    });

    const result = streamText({
      model: provider.chatModel(view.model),
      system,
      messages: params.messages,
      abortSignal: params.signal,
    });
    for await (const chunk of result.textStream) {
      if (chunk) yield { type: "delta", text: chunk };
    }
    params.agentStore.incrementChatCount();
  } catch (error) {
    if (params.signal.aborted) return;
    const raw = error instanceof Error ? error.message : "调用模型失败，请检查网络或配置。";
    yield { type: "error", message: redactSecrets(raw, secret) };
  }
}
