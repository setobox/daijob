import {
  AGENT_PROVIDERS,
  redactSecrets,
  resolveProviderBaseUrl,
  type AgentProviderId,
  type ProviderRegion,
} from "@daijob/core";
import { z } from "zod";

const OpenAiModelsSchema = z.object({
  data: z.array(z.object({ id: z.string().min(1) })),
});

const GeminiModelsSchema = z.object({
  models: z.array(z.object({ name: z.string().min(1) })),
});

export type DiscoveryResult =
  | { ok: true; models: string[]; resolvedEndpoint?: string; listUnavailable?: boolean }
  | {
      ok: false;
      code: "authentication" | "connection" | "rate-limit" | "invalid-endpoint";
      message: string;
    };

async function fetchJson(
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<{ status: number; body: unknown }> {
  const response = await fetch(url, {
    method: "GET",
    headers,
    redirect: "error",
    signal,
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status, body };
}

function classifyHttpError(status: number): "authentication" | "rate-limit" | "connection" {
  if (status === 401 || status === 403) return "authentication";
  if (status === 429) return "rate-limit";
  return "connection";
}

function errorMessage(
  code: "authentication" | "rate-limit" | "connection" | "invalid-endpoint",
): string {
  switch (code) {
    case "authentication":
      return "密钥无效或无权限，请检查是否选对了服务商或线路。";
    case "rate-limit":
      return "当前服务请求过于频繁或额度不足，请稍后再试。";
    case "invalid-endpoint":
      return "服务地址无效，请填写 HTTPS 地址或本机 / 局域网地址。";
    case "connection":
      return "无法连接到该服务商，请检查网络或服务地址。";
  }
}

/**
 * 验密并拉取可用模型列表：
 * - 自定义接口在 404/405 或空列表且未以版本段结尾时，自动补 `/v1` 重试一次；
 * - 像豆包这类不开放列表接口的平台直接返回推荐模型，允许手动输入。
 */
export async function discoverModels(params: {
  providerId: AgentProviderId;
  apiKey?: string;
  region?: ProviderRegion;
  customEndpoint?: string;
  signal: AbortSignal;
}): Promise<DiscoveryResult> {
  const meta = AGENT_PROVIDERS[params.providerId];
  const baseUrl = resolveProviderBaseUrl(params.providerId, {
    ...(params.region !== undefined && { region: params.region }),
    ...(params.customEndpoint !== undefined && { customEndpoint: params.customEndpoint }),
  });

  if (!baseUrl) {
    return { ok: false, code: "invalid-endpoint", message: errorMessage("invalid-endpoint") };
  }

  if (meta.listsModels === false) {
    return {
      ok: true,
      models: [...meta.recommendedModels],
      listUnavailable: true,
    };
  }

  const normalized = baseUrl.replace(/\/$/, "");

  try {
    if (params.providerId === "gemini") {
      if (!params.apiKey) {
        return { ok: false, code: "authentication", message: errorMessage("authentication") };
      }
      const { status, body } = await fetchJson(
        `${normalized}/models?key=${encodeURIComponent(params.apiKey)}`,
        {},
        params.signal,
      );
      if (status < 200 || status >= 300) {
        const code = classifyHttpError(status);
        return { ok: false, code, message: errorMessage(code) };
      }
      const parsed = GeminiModelsSchema.safeParse(body);
      const ids = parsed.success
        ? parsed.data.models
            .map((item) => item.name.replace(/^models\//, ""))
            .filter((id) => /^gemini-/i.test(id))
        : [];
      return {
        ok: true,
        models: ids.length > 0 ? ids : [...meta.recommendedModels],
      };
    }

    const headers: Record<string, string> =
      params.providerId === "anthropic"
        ? {
            "anthropic-version": "2023-06-01",
            ...(params.apiKey ? { "x-api-key": params.apiKey } : {}),
          }
        : params.apiKey
          ? { Authorization: `Bearer ${params.apiKey}` }
          : {};

    const attempt = async (endpoint: string) =>
      fetchJson(`${endpoint}/models`, headers, params.signal);

    let activeEndpoint = normalized;
    let res = await attempt(activeEndpoint);
    let parsed = OpenAiModelsSchema.safeParse(res.body);

    const shouldTryV1 =
      params.providerId === "custom" &&
      !/\/v\d+(?:alpha|beta)?$/i.test(activeEndpoint) &&
      (res.status === 404 || res.status === 405 || (res.status === 200 && !parsed.success));

    if (shouldTryV1) {
      const withV1 = `${activeEndpoint}/v1`;
      const retry = await attempt(withV1);
      const retryParsed = OpenAiModelsSchema.safeParse(retry.body);
      if (retry.status >= 200 && retry.status < 300 && retryParsed.success) {
        activeEndpoint = withV1;
        res = retry;
        parsed = retryParsed;
      }
    }

    if (res.status === 401 || res.status === 403 || res.status === 429) {
      const code = classifyHttpError(res.status);
      return { ok: false, code, message: errorMessage(code) };
    }

    if (res.status < 200 || res.status >= 300) {
      if (params.providerId === "custom") {
        return {
          ok: true,
          models: [],
          resolvedEndpoint: activeEndpoint,
          listUnavailable: true,
        };
      }
      const code = classifyHttpError(res.status);
      return { ok: false, code, message: errorMessage(code) };
    }

    const ids = parsed.success ? parsed.data.data.map((item) => item.id) : [];
    return {
      ok: true,
      models: ids.length > 0 ? ids : [...meta.recommendedModels],
      ...(params.providerId === "custom" && { resolvedEndpoint: activeEndpoint }),
      ...(ids.length === 0 && { listUnavailable: true }),
    };
  } catch (error) {
    const detail = error instanceof Error ? redactSecrets(error.message, params.apiKey) : "";
    return {
      ok: false,
      code: "connection",
      message: detail ? `无法连接到服务：${detail}` : errorMessage("connection"),
    };
  }
}
