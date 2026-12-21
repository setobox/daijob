import {
  AgentConnectionViewSchema,
  type AgentConnectInput,
  type AgentConnectionView,
  type AgentProviderId,
  type AgentUpdateInput,
} from "@daijob/core/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, jsonRequest } from "../../lib/api-request.ts";

export const agentConnectionKey = ["agent", "connection"] as const;

const connectResponseSchema = z.object({
  connection: AgentConnectionViewSchema,
  listUnavailable: z.boolean(),
});

export function useAgentConnection() {
  return useQuery({
    queryKey: agentConnectionKey,
    queryFn: ({ signal }) => apiRequest("/agent/connection", AgentConnectionViewSchema, { signal }),
    retry: false,
  });
}

export function useAgentMutations() {
  const client = useQueryClient();

  const setView = (view: AgentConnectionView) => {
    client.setQueryData(agentConnectionKey, view);
  };

  const connect = useMutation({
    mutationFn: (input: AgentConnectInput) =>
      apiRequest("/agent/connect", connectResponseSchema, jsonRequest("POST", input)),
    onSuccess: (data) => setView(data.connection),
  });

  const update = useMutation({
    mutationFn: (input: AgentUpdateInput) =>
      apiRequest("/agent/connection", AgentConnectionViewSchema, jsonRequest("PATCH", input)),
    onSuccess: setView,
  });

  const refreshModels = useMutation({
    mutationFn: () =>
      apiRequest("/agent/models/refresh", connectResponseSchema, jsonRequest("POST", {})),
    onSuccess: (data) => setView(data.connection),
  });

  const removeKey = useMutation({
    mutationFn: (providerId: AgentProviderId) =>
      apiRequest(`/agent/key/${encodeURIComponent(providerId)}`, AgentConnectionViewSchema, {
        method: "DELETE",
      }),
    onSuccess: setView,
  });

  const clearChats = useMutation({
    mutationFn: () =>
      apiRequest("/agent/chat", AgentConnectionViewSchema, {
        method: "DELETE",
      }),
    onSuccess: setView,
  });

  return { connect, update, refreshModels, removeKey, clearChats };
}
