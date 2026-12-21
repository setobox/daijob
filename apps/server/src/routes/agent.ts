import {
  AgentChatInputSchema,
  AgentConnectInputSchema,
  AgentProviderIdSchema,
  AgentUpdateInputSchema,
  endpointUrlProblem,
  type ProfileStore,
} from "@daijob/core";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { AgentSettingsStore } from "../ai/agent-store.ts";
import { discoverModels } from "../ai/discovery.ts";
import { streamAssistantReply } from "../ai/runner.ts";
import { errorResponse } from "../errors.ts";
import { isLocalWrite, jsonBody } from "../http-input.ts";

export type ModelDiscoverer = typeof discoverModels;

export function agentRoutes(
  getStore: () => ProfileStore,
  agentStore: AgentSettingsStore,
  discover: ModelDiscoverer = discoverModels,
) {
  return new Hono()
    .get("/agent/connection", (context) => {
      context.header("Cache-Control", "no-store");
      return context.json(agentStore.getView());
    })
    .post("/agent/connect", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = AgentConnectInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) {
        return errorResponse(context, "INVALID_AGENT_REQUEST", "请检查服务商、密钥或服务地址。");
      }

      const data = parsed.data;
      if (data.providerId === "custom") {
        const problem = endpointUrlProblem(data.customEndpoint ?? "");
        if (problem) {
          return errorResponse(
            context,
            "INVALID_ENDPOINT",
            problem === "plain-http"
              ? "公网服务请使用 HTTPS 地址，仅本机或局域网允许 HTTP。"
              : "请填写有效的服务地址（例如 https://api.example.com/v1）。",
          );
        }
      }

      const liveKey =
        data.apiKey?.trim() || (data.envName ? process.env[data.envName]?.trim() : undefined);
      if (data.providerId !== "custom" && !liveKey) {
        return errorResponse(
          context,
          "MISSING_KEY",
          "请粘贴有效的 API 密钥或填写已设置的环境变量名。",
        );
      }

      const probe = await discover({
        providerId: data.providerId,
        ...(liveKey && { apiKey: liveKey }),
        ...(data.region !== undefined && { region: data.region }),
        ...(data.customEndpoint && { customEndpoint: data.customEndpoint }),
        signal: context.req.raw.signal,
      });

      if (!probe.ok) {
        return errorResponse(context, "AGENT_CONNECT_FAILED", probe.message);
      }

      const credential = data.apiKey?.trim()
        ? ({ kind: "sealed", secret: data.apiKey.trim() } as const)
        : data.envName
          ? ({ kind: "env", name: data.envName } as const)
          : ({ kind: "none" } as const);

      const view = agentStore.saveConnection({
        providerId: data.providerId,
        credential,
        ...(data.region !== undefined && { region: data.region }),
        ...(probe.resolvedEndpoint
          ? { customEndpoint: probe.resolvedEndpoint }
          : data.customEndpoint
            ? { customEndpoint: data.customEndpoint }
            : {}),
        ...(data.model && { model: data.model }),
        discoveredModels: probe.models,
      });

      return context.json({
        connection: view,
        listUnavailable: probe.listUnavailable ?? false,
      });
    })
    .patch("/agent/connection", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = AgentUpdateInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) {
        return errorResponse(context, "INVALID_AGENT_REQUEST", "配置项无效，请检查后重试。");
      }
      if (parsed.data.customEndpoint !== undefined && parsed.data.customEndpoint.trim() !== "") {
        const problem = endpointUrlProblem(parsed.data.customEndpoint);
        if (problem) {
          return errorResponse(
            context,
            "INVALID_ENDPOINT",
            problem === "plain-http"
              ? "公网服务请使用 HTTPS 地址，仅本机或局域网允许 HTTP。"
              : "请填写有效的服务地址。",
          );
        }
      }
      const view = agentStore.update(parsed.data);
      return context.json(view);
    })
    .post("/agent/models/refresh", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const current = agentStore.getView();
      if (!current.activeProvider) {
        return errorResponse(context, "NOT_CONNECTED", "尚未选择服务商。");
      }
      const secret = agentStore.vault.resolveSecret(current.activeProvider);
      const probe = await discover({
        providerId: current.activeProvider,
        ...(secret && { apiKey: secret }),
        region: current.region,
        customEndpoint: current.customEndpoint,
        signal: context.req.raw.signal,
      });
      if (!probe.ok) {
        return errorResponse(context, "AGENT_CONNECT_FAILED", probe.message);
      }
      const view = agentStore.update({
        ...(probe.resolvedEndpoint && { customEndpoint: probe.resolvedEndpoint }),
        discoveredModels: probe.models,
      });
      return context.json({
        connection: view,
        listUnavailable: probe.listUnavailable ?? false,
      });
    })
    .delete("/agent/key/:providerId", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = AgentProviderIdSchema.safeParse(context.req.param("providerId"));
      if (!parsed.success) return errorResponse(context, "INVALID_PROVIDER_ID", "服务商标识无效。");
      return context.json(agentStore.removeKey(parsed.data));
    })
    .delete("/agent/chat", (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      return context.json(agentStore.clearChatCount());
    })
    .post("/agent/chat", async (context) => {
      if (!isLocalWrite(context)) return errorResponse(context, "INVALID_HOST");
      const parsed = AgentChatInputSchema.safeParse(await jsonBody(context));
      if (!parsed.success) {
        return errorResponse(context, "INVALID_CHAT_REQUEST", "消息不能为空。");
      }

      const store = getStore();
      const facts = store.listFacts();
      const job = parsed.data.context?.jobId ? store.getJob(parsed.data.context.jobId) : null;

      return streamSSE(context, async (stream) => {
        for await (const event of streamAssistantReply({
          agentStore,
          messages: parsed.data.messages,
          facts,
          ...(parsed.data.context?.page && { page: parsed.data.context.page }),
          job,
          signal: context.req.raw.signal,
        })) {
          await stream.writeSSE({
            event: event.type,
            data: JSON.stringify(event),
          });
        }
        await stream.writeSSE({ event: "done", data: JSON.stringify({ type: "done" }) });
      });
    });
}
