import { expect, test } from "vite-plus/test";
import { loadLlmConfig } from "../src/config.js";

test("requires a model", () => {
  expect(() => loadLlmConfig({})).toThrow(
    [
      "LLM 配置不完整。",
      "",
      "未设置 DAIJOB_MODEL。请将它设为 LLM 服务提供的模型 ID。",
      "",
      "PowerShell：",
      '  $env:DAIJOB_MODEL = "你的模型 ID"',
      "",
      "macOS/Linux：",
      '  export DAIJOB_MODEL="你的模型 ID"',
    ].join("\n"),
  );
});

test("requires an API key for the official OpenAI endpoint", () => {
  expect(() => loadLlmConfig({ DAIJOB_MODEL: "gpt-test" })).toThrow(
    "如果你使用无需鉴权的本地服务或其他 OpenAI 兼容服务，",
  );
});

test.each(["localhost:11434", "invalid", "http://", "file:///tmp/model"])(
  "explains how to fix an invalid endpoint: %s",
  (baseURL) => {
    expect(() =>
      loadLlmConfig({
        DAIJOB_MODEL: "local-model",
        DAIJOB_BASE_URL: baseURL,
      }),
    ).toThrow("请使用完整的 HTTP 或 HTTPS 地址");
  },
);

test("allows a custom endpoint without an API key", () => {
  expect(
    loadLlmConfig({
      DAIJOB_MODEL: "local-model",
      DAIJOB_BASE_URL: "http://localhost:11434/v1/",
    }),
  ).toEqual({
    modelId: "local-model",
    baseURL: "http://localhost:11434/v1",
  });
});
