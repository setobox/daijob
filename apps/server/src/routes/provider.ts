import { ProviderConfigSchema, type ProfileStore } from "@daijob/core";
import { Hono } from "hono";
import { z } from "zod";
import { errorResponse } from "../errors.ts";
import { isLocalWrite, jsonBody } from "../http-input.ts";

const editable = ProviderConfigSchema.pick({ endpoint: true, model: true, credential: true });
const input = editable.extend({
  expectedRevision: z.int().positive().nullable(),
  supportsImages: z.boolean(),
});

export function providerRoutes(getStore: () => ProfileStore) {
  return new Hono()
    .get("/settings/provider", (context) => {
      const config = getStore().getProvider();
      context.header("Cache-Control", "no-store");
      return context.json(
        config
          ? {
              revision: config.revision,
              endpoint: config.endpoint,
              model: config.model,
              envName: config.credential.kind === "env" ? config.credential.name : "",
              supportsImages: config.capabilities.imageInput === "supported",
            }
          : null,
      );
    })
    .put("/settings/provider", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = input.safeParse(await jsonBody(context));
      if (!parsed.success)
        return errorResponse(
          context,
          "INVALID_PROVIDER_REQUEST",
          "请检查模型地址、名称和密钥环境变量名",
        );
      const { expectedRevision, supportsImages, ...fields } = parsed.data;
      const store = getStore();
      const previous = store.getProvider();
      if ((previous?.revision ?? null) !== expectedRevision)
        return errorResponse(context, "REVISION_CONFLICT");
      store.saveProvider(
        {
          ...fields,
          type: "openai-compatible",
          sendingScope: previous?.sendingScope ?? "conversation",
          capabilities: {
            imageInput: supportsImages ? "supported" : "unsupported",
            streaming: "supported",
            structuredOutput: "supported",
            cancellation: "supported",
          },
        },
        expectedRevision,
      );
      return context.json({ saved: true });
    });
}
