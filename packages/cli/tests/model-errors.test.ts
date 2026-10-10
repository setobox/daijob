import { expect, test } from "vite-plus/test";
import {
  ModelRequestError,
  protectModelResponse,
  providerRequestError,
  type ModelErrorKind,
} from "../src/providers/model-errors.js";

test.each<[unknown, ModelErrorKind]>([
  [{ statusCode: 401 }, "auth"],
  [{ statusCode: 403 }, "auth"],
  [{ statusCode: 429 }, "rate-limit"],
  [new Error("fetch failed", { cause: { code: "ECONNREFUSED" } }), "network"],
  [{ name: "TimeoutError" }, "timeout"],
  [{ name: "AbortError" }, "cancelled"],
  [{ statusCode: 404, message: "model_not_found" }, "model-not-found"],
  [{ statusCode: 400, message: "System messages are not allowed" }, "unsupported-system-message"],
  [{ statusCode: 400, message: "Tool calling is not supported" }, "unsupported-tool-calling"],
  [{ name: "AI_TypeValidationError" }, "invalid-response"],
  [{ statusCode: 503 }, "provider"],
  [new Error("unrecognized failure"), "unknown"],
])("classifies provider failures without exposing original data: %j", (input, kind) => {
  const error = providerRequestError(input);
  expect(error.kind).toBe(kind);
  expect(providerRequestError(error)).toBe(error);
});

test("safe diagnostics survive streaming and aggregate failure without retaining secrets", async () => {
  const secret = "sk-private-body-credential";
  const source = Object.assign(new Error(`System messages are not allowed ${secret}`), {
    statusCode: 400,
    responseBody: secret,
    requestBodyValues: { apiKey: secret },
  });
  const response = protectModelResponse({
    textStream: (async function* () {
      yield "partial";
      throw source;
    })(),
    text: Promise.reject(source),
    eventStream: (async function* () {
      yield { type: "text.delta" as const, text: "partial" };
      throw source;
    })(),
  });
  const consume = async () => {
    for await (const _chunk of response.textStream) {
      /* drain */
    }
  };
  await expect(consume()).rejects.toMatchObject({ kind: "unsupported-system-message" });
  await expect(response.text).rejects.toMatchObject({ kind: "unsupported-system-message" });
  const events = async () => {
    for await (const _event of response.eventStream!) {
      /* drain */
    }
  };
  await expect(events()).rejects.toBeInstanceOf(ModelRequestError);
  const error = providerRequestError(source);
  expect(error.details).toContain("400");
  expect(error.details).not.toContain(secret);
  expect(JSON.stringify(error)).not.toContain(secret);
  expect(error).not.toHaveProperty("cause");
});
