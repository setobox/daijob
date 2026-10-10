import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createModel } from "@daijob/model";
import { z } from "zod";
import { createHash } from "node:crypto";
import { DomainError, type Settings, type Embedder } from "@daijob/core";
import type { Generator } from "@daijob/core";
export type { Generator } from "@daijob/core";
export function generator(settings: () => Settings): Generator {
  return {
    async generate(system, prompt, signal) {
      const config = settings().chat;
      if (!config.baseURL || !config.modelId)
        throw new DomainError("请先在设置中配置生成模型。", 422);
      const client = createOpenAICompatible({
        name: "daijob",
        baseURL: config.baseURL,
        ...(config.apiKey ? { apiKey: config.apiKey } : {}),
      });
      const model = createModel({ languageModel: client.chatModel(config.modelId) });
      try {
        let text = "";
        const result = model.stream({
          system,
          messages: [{ role: "user", content: prompt }],
          signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]),
        });
        for await (const event of result.eventStream ?? []) {
          if (event.type === "text.delta") text += event.text;
          if (text.length > 160000) throw new DomainError("模型返回内容过长，请缩小请求范围。");
        }
        // Also consume the completion promise so transport failures cannot masquerade as valid partial JSON.
        await result.text;
        signal.throwIfAborted();
        if (!text.trim()) throw new DomainError("模型未返回完整内容，请重试。");
        return text;
      } catch (error) {
        if (error instanceof DomainError) throw error;
        signal.throwIfAborted();
        throw new DomainError("生成模型请求失败，请检查地址、模型、凭据或额度后重试。", 502);
      }
    },
  };
}
export function embedder(settings: () => Settings, fetcher: typeof fetch = fetch): Embedder | null {
  const c = settings().embedding;
  if (!c.enabled || !c.baseURL || !c.modelId) return null;
  return {
    signature: createHash("sha256").update(`${c.baseURL}:${c.modelId}`).digest("hex"),
    async embed(texts, signal) {
      const response = await fetcher(`${c.baseURL.replace(/\/$/u, "")}/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(c.apiKey ? { Authorization: `Bearer ${c.apiKey}` } : {}),
        },
        body: JSON.stringify({ model: c.modelId, input: texts }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok) throw new DomainError("Embedding 请求失败。", 502);
      const result = z
        .object({
          data: z.array(
            z.object({
              index: z.number().int().nonnegative(),
              embedding: z.array(z.number().finite()).min(1).max(32768),
            }),
          ),
        })
        .parse(await response.json());
      if (
        result.data.length !== texts.length ||
        new Set(result.data.map((x) => x.index)).size !== texts.length
      )
        throw new DomainError("Embedding 结果不完整。", 502);
      return texts.map((_, i) => {
        const vector = result.data.find((x) => x.index === i)?.embedding;
        if (!vector) throw new DomainError("Embedding 结果缺失。", 502);
        return vector;
      });
    },
  };
}

export { parseGenerated } from "@daijob/core";
