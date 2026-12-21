import {
  WebResumeSchema,
  type ResumeDensity,
  type ResumeItem,
  type WebResume,
} from "@daijob/core/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest, jsonRequest } from "../../lib/api-request.ts";

export const resumesListKey = ["resumes", "list"] as const;
export const resumeDetailKey = (id: string) => ["resumes", "detail", id] as const;

export function useResumes() {
  return useQuery({
    queryKey: resumesListKey,
    queryFn: ({ signal }) => apiRequest("/resumes", z.array(WebResumeSchema), { signal }),
    retry: false,
  });
}

export function useResume(id: string | undefined) {
  return useQuery({
    queryKey: resumeDetailKey(id ?? ""),
    enabled: Boolean(id),
    queryFn: ({ signal }) =>
      apiRequest(`/resumes/${encodeURIComponent(id ?? "")}`, WebResumeSchema, { signal }),
    retry: false,
  });
}

export function useResumeMutations() {
  const client = useQueryClient();

  const sync = (resume: WebResume) => {
    client.setQueryData(resumeDetailKey(resume.id), resume);
    void client.invalidateQueries({ queryKey: resumesListKey });
  };

  const create = useMutation({
    mutationFn: (input: { title: string; jobId: string | null }) =>
      apiRequest("/resumes", WebResumeSchema, jsonRequest("POST", input)),
    onSuccess: sync,
  });

  const update = useMutation({
    mutationFn: ({
      id,
      ...patch
    }: {
      id: string;
      title?: string;
      density?: ResumeDensity;
      items?: ResumeItem[];
    }) =>
      apiRequest(
        `/resumes/${encodeURIComponent(id)}`,
        WebResumeSchema,
        jsonRequest("PATCH", patch),
      ),
    onSuccess: sync,
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/resumes/${encodeURIComponent(id)}`, z.object({ deleted: z.literal(true) }), {
        method: "DELETE",
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: resumesListKey }),
  });

  const tailor = useMutation({
    mutationFn: (id: string) =>
      apiRequest(
        `/resumes/${encodeURIComponent(id)}/tailor`,
        z.object({ resume: WebResumeSchema, mode: z.enum(["applied", "pending-approval"]) }),
        jsonRequest("POST", {}),
      ),
    onSuccess: (res) => sync(res.resume),
  });

  const approvePlan = useMutation({
    mutationFn: (id: string) =>
      apiRequest(
        `/resumes/${encodeURIComponent(id)}/tailor/approve`,
        WebResumeSchema,
        jsonRequest("POST", {}),
      ),
    onSuccess: sync,
  });

  const rejectPlan = useMutation({
    mutationFn: (id: string) =>
      apiRequest(
        `/resumes/${encodeURIComponent(id)}/tailor/reject`,
        WebResumeSchema,
        jsonRequest("POST", {}),
      ),
    onSuccess: sync,
  });

  const rollback = useMutation({
    mutationFn: (id: string) =>
      apiRequest(
        `/resumes/${encodeURIComponent(id)}/rollback`,
        WebResumeSchema,
        jsonRequest("POST", {}),
      ),
    onSuccess: sync,
  });

  return { create, update, remove, tailor, approvePlan, rejectPlan, rollback };
}

export async function downloadResumePdf(id: string, title: string) {
  const response = await fetch(`/api/resumes/${encodeURIComponent(id)}/export/pdf`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  if (!response.ok) {
    const body = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(await response.json().catch(() => null));
    throw new Error(body.data?.error.message ?? "导出 PDF 失败，请重试");
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${title}.pdf`;
  anchor.click();
  URL.revokeObjectURL(url);
}

export async function downloadResumeMarkdown(id: string, title: string) {
  const response = await fetch(`/api/resumes/${encodeURIComponent(id)}/export/markdown`);
  if (!response.ok) throw new Error("导出 Markdown 失败");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${title}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
}
