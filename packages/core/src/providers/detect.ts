import type { AgentProviderId } from "./catalog.ts";

/** 最小可用密钥形态（纯离线本地判断，不发网络请求）。 */
const KEY_USABLE = /^[A-Za-z0-9_.-]{12,}$/;
const SK_HEX = /^sk-[0-9a-f]{32,}$/i;
const SK_PARTIAL = /^s(k(-[0-9a-f]{0,31})?)?$/i;

export type KeyShape = AgentProviderId | "empty" | "partial" | "ambiguous" | "unknown";

export function keyLooksUsable(raw: string): boolean {
  return KEY_USABLE.test(raw.trim());
}

/** 仅按密钥前缀/格式离线识别服务商，绝不向外部发请求。 */
export function detectProviderFromKey(raw: string): AgentProviderId | null {
  const key = raw.trim();
  if (key.startsWith("sk-or-")) return "openrouter";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (/^sk-(?:proj|svcacct|admin|None)-/.test(key)) return "openai";
  if (key.startsWith("pplx-")) return "perplexity";
  if (/^ms[-_]/.test(key)) return "modelscope";
  if (/^AIza[\w-]{20,}$/.test(key)) return "gemini";
  if (/^[0-9a-f]{32}\.[A-Za-z0-9]{16}$/.test(key)) return "zhipu";
  return null;
}

export function readKeyShape(raw: string): KeyShape {
  const key = raw.trim();
  if (!key) return "empty";
  const matched = detectProviderFromKey(key);
  if (matched) return matched;
  if (SK_HEX.test(key)) return "ambiguous";
  if (SK_PARTIAL.test(key)) return "partial";
  return "unknown";
}

export function isLoopbackOrLocalHttp(rawUrl: string): boolean {
  if (!URL.canParse(rawUrl)) return false;
  const url = new URL(rawUrl);
  if (url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.") ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host)
  );
}

export function endpointUrlProblem(rawUrl: string): "empty" | "invalid" | "plain-http" | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "empty";
  if (!URL.canParse(trimmed)) return "invalid";
  const url = new URL(trimmed);
  if (url.username || url.password || url.search || url.hash) return "invalid";
  if (url.protocol === "https:") return null;
  if (url.protocol === "http:") {
    return isLoopbackOrLocalHttp(trimmed) ? null : "plain-http";
  }
  return "invalid";
}

/** 脱敏错误信息中的活密钥和类密钥片段。 */
export function redactSecrets(text: string, liveKey?: string): string {
  let cleaned = text;
  if (liveKey && liveKey.trim().length >= 8) {
    cleaned = cleaned.split(liveKey.trim()).join("[已隐藏密钥]");
  }
  return cleaned
    .replace(/(?:sk-[A-Za-z0-9_-]{8,}|AIza[\w-]{16,}|pplx-[A-Za-z0-9_-]{8,})/g, "[已隐藏密钥]")
    .replace(/Bearer\s+\S+/gi, "Bearer [已隐藏密钥]");
}
