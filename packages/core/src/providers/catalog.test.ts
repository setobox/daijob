import { describe, expect, it } from "vite-plus/test";
import {
  AGENT_PROVIDERS,
  isRegionSplitProvider,
  prettyModelName,
  resolveProviderBaseUrl,
} from "./catalog.ts";
import {
  detectProviderFromKey,
  endpointUrlProblem,
  isLoopbackOrLocalHttp,
  readKeyShape,
  redactSecrets,
} from "./detect.ts";

describe("智能体服务商目录与离线 Key 识别", () => {
  it("离线准确识别唯一前缀服务商，模糊前缀归类为 ambiguous", () => {
    expect(detectProviderFromKey("sk-ant-api03-abcdef123456")).toBe("anthropic");
    expect(detectProviderFromKey("sk-or-v1-abcdef123456")).toBe("openrouter");
    expect(detectProviderFromKey("sk-proj-abcdef123456")).toBe("openai");
    expect(detectProviderFromKey("AIzaSyD1234567890abcdef123456")).toBe("gemini");
    expect(detectProviderFromKey("pplx-abcdef1234567890")).toBe("perplexity");
    expect(detectProviderFromKey("ms-abcdef1234567890")).toBe("modelscope");
    expect(detectProviderFromKey("0123456789abcdef0123456789abcdef.AbCdEf0123456789")).toBe(
      "zhipu",
    );

    expect(readKeyShape("sk-0123456789abcdef0123456789abcdef")).toBe("ambiguous");
    expect(readKeyShape("sk-1234")).toBe("partial");
    expect(readKeyShape("   ")).toBe("empty");
    expect(readKeyShape("custom-token-value-123456")).toBe("unknown");
  });

  it("正确区分双线路服务商并解析区域地址", () => {
    expect(isRegionSplitProvider("qwen")).toBe(true);
    expect(isRegionSplitProvider("zhipu")).toBe(true);
    expect(isRegionSplitProvider("moonshot")).toBe(true);
    expect(isRegionSplitProvider("openai")).toBe(false);

    expect(resolveProviderBaseUrl("qwen", { region: 0 })).toContain("dashscope-intl");
    expect(resolveProviderBaseUrl("qwen", { region: 1 })).toContain("dashscope.aliyuncs.com");
    expect(resolveProviderBaseUrl("custom", { customEndpoint: "http://127.0.0.1:11434/v1" })).toBe(
      "http://127.0.0.1:11434/v1",
    );
  });

  it("允许 HTTPS 与本机/局域网 HTTP，拒绝公网明文 HTTP", () => {
    expect(endpointUrlProblem("https://api.example.com/v1")).toBeNull();
    expect(endpointUrlProblem("http://127.0.0.1:11434/v1")).toBeNull();
    expect(endpointUrlProblem("http://192.168.1.10:8000/v1")).toBeNull();
    expect(isLoopbackOrLocalHttp("http://192.168.1.10:8000/v1")).toBe(true);
    expect(endpointUrlProblem("http://api.example.com/v1")).toBe("plain-http");
    expect(endpointUrlProblem("not-a-url")).toBe("invalid");
  });

  it("清理模型友好名称与敏感错误信息", () => {
    expect(prettyModelName("anthropic/claude-sonnet-4-5-20250929")).toBe("claude-sonnet-4-5");
    expect(prettyModelName("deepseek-chat")).toBe("deepseek-chat");
    expect(AGENT_PROVIDERS.anthropic.visionGuess("claude-sonnet-4-5")).toBe(true);
    expect(
      redactSecrets("Error with sk-ant-secret1234567890", "sk-ant-secret1234567890"),
    ).not.toContain("secret1234567890");
  });
});
