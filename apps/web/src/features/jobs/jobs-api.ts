import {
  JobEvidenceReportSchema,
  WebJobViewSchema,
  type JobStatus,
  type WebJobRequirement,
} from "@daijob/core/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, jsonRequest } from "../../lib/api-request.ts";

export const jobsWorkspaceKey = ["jobs", "workspace"] as const;
export const jobEvidenceKey = (jobId: string) => ["jobs", "evidence", jobId] as const;

export function useJobWorkspaces() {
  return useQuery({
    queryKey: jobsWorkspaceKey,
    queryFn: ({ signal }) => apiRequest("/jobs/workspace", z.array(WebJobViewSchema), { signal }),
    retry: false,
  });
}

export function useJobEvidence(jobId: string | undefined) {
  return useQuery({
    queryKey: jobEvidenceKey(jobId ?? ""),
    enabled: Boolean(jobId),
    queryFn: ({ signal }) =>
      apiRequest(`/jobs/${encodeURIComponent(jobId ?? "")}/evidence`, JobEvidenceReportSchema, {
        signal,
      }),
    retry: false,
  });
}

export function useJobMutations() {
  const client = useQueryClient();
  const refreshAll = (jobId?: string) => {
    void client.invalidateQueries({ queryKey: jobsWorkspaceKey });
    if (jobId) void client.invalidateQueries({ queryKey: jobEvidenceKey(jobId) });
  };

  const create = useMutation({
    mutationFn: (input: { name: string; company?: string; jdText?: string }) =>
      apiRequest("/jobs", WebJobViewSchema, jsonRequest("POST", input)),
    onSuccess: () => refreshAll(),
  });

  const update = useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: string;
      name?: string;
      company?: string;
      status?: JobStatus;
      jdText?: string;
      notes?: string;
    }) =>
      apiRequest(`/jobs/${encodeURIComponent(id)}`, WebJobViewSchema, jsonRequest("PATCH", patch)),
    onSuccess: (job) => refreshAll(job.id),
  });

  const archive = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/jobs/${encodeURIComponent(id)}`, z.object({ archived: z.literal(true) }), {
        method: "DELETE",
      }),
    onSuccess: () => refreshAll(),
  });

  const parseJd = useMutation({
    mutationFn: (id: string) =>
      apiRequest(
        `/jobs/${encodeURIComponent(id)}/parse-jd`,
        z.object({ job: WebJobViewSchema, usedAi: z.boolean() }),
        jsonRequest("POST", {}),
      ),
    onSuccess: (res) => refreshAll(res.job.id),
  });

  const saveRequirements = useMutation({
    mutationFn: ({ id, requirements }: { id: string; requirements: WebJobRequirement[] }) =>
      apiRequest(
        `/jobs/${encodeURIComponent(id)}/requirements`,
        WebJobViewSchema,
        jsonRequest("PUT", { requirements }),
      ),
    onSuccess: (job) => refreshAll(job.id),
  });

  const followupFact = useMutation({
    mutationFn: ({
      id,
      title,
      description,
      kind,
    }: {
      id: string;
      title: string;
      description: string;
      kind: "project" | "skill";
    }) =>
      apiRequest(
        `/jobs/${encodeURIComponent(id)}/followup-fact`,
        z.object({ factId: z.string(), evidence: JobEvidenceReportSchema }),
        jsonRequest("POST", { title, description, kind }),
      ),
    onSuccess: (res, vars) => {
      client.setQueryData(jobEvidenceKey(vars.id), res.evidence);
      void client.invalidateQueries({ queryKey: ["profile"] });
    },
  });

  return { create, update, archive, parseJd, saveRequirements, followupFact };
}
