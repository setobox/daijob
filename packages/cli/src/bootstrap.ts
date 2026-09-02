import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createAgent, type Agent } from "@daijob/agent";
import { createModel } from "@daijob/model";
import type { LlmConfig } from "./config.js";

export function createApplicationAgent(config: LlmConfig): Agent {
  const provider = createOpenAICompatible({
    name: "daijob",
    baseURL: config.baseURL,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
  });

  const model = createModel({
    languageModel: provider.chatModel(config.modelId),
  });

  return createAgent({ model });
}
