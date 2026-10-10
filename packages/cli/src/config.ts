import { z } from "zod";

const officialBaseURL = "https://api.openai.com/v1";

const urlSchema = z.url().refine((value) => {
  if (!URL.canParse(value)) {
    return false;
  }
  const protocol = new URL(value).protocol;
  return protocol === "http:" || protocol === "https:";
});

export interface LlmConfig {
  modelId: string;
  baseURL: string;
  apiKey?: string;
}

export class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

function normalizeBaseURL(baseURL: string): string {
  return baseURL.replace(/\/+$/, "");
}

function getMissingModelMessage(): string {
  return [
    "LLM 配置不完整。",
    "",
    "未设置 DAIJOB_MODEL。请将它设为 LLM 服务提供的模型 ID。",
    "",
    "PowerShell：",
    '  $env:DAIJOB_MODEL = "你的模型 ID"',
    "",
    "macOS/Linux：",
    '  export DAIJOB_MODEL="你的模型 ID"',
  ].join("\n");
}

function getMissingApiKeyMessage(): string {
  return [
    "未设置 OpenAI API 密钥。",
    "",
    `当前使用默认接口地址 ${officialBaseURL}，因此必须设置 DAIJOB_API_KEY。`,
    "",
    "PowerShell：",
    '  $env:DAIJOB_API_KEY = "你的 API 密钥"',
    "",
    "macOS/Linux：",
    '  export DAIJOB_API_KEY="你的 API 密钥"',
    "",
    "如果你使用无需鉴权的本地服务或其他 OpenAI 兼容服务，",
    "请改为设置 DAIJOB_BASE_URL，例如：",
    '  $env:DAIJOB_BASE_URL = "http://localhost:11434/v1"',
  ].join("\n");
}

export function loadLlmConfig(environment: NodeJS.ProcessEnv = process.env): LlmConfig {
  const modelId = environment.DAIJOB_MODEL?.trim();

  if (!modelId) {
    throw new LlmConfigError(getMissingModelMessage());
  }

  const configuredBaseURL = environment.DAIJOB_BASE_URL?.trim();

  if (configuredBaseURL && !urlSchema.safeParse(configuredBaseURL).success) {
    throw new LlmConfigError(
      [
        "DAIJOB_BASE_URL 不是有效的 LLM 接口地址。",
        "",
        "请使用完整的 HTTP 或 HTTPS 地址，例如：",
        '  $env:DAIJOB_BASE_URL = "http://localhost:11434/v1"',
      ].join("\n"),
    );
  }

  const baseURL = normalizeBaseURL(configuredBaseURL ?? officialBaseURL);
  const apiKey = environment.DAIJOB_API_KEY?.trim() || undefined;

  if (baseURL === officialBaseURL && apiKey === undefined) {
    throw new LlmConfigError(getMissingApiKeyMessage());
  }

  return {
    modelId,
    baseURL,
    ...(apiKey === undefined ? {} : { apiKey }),
  };
}
