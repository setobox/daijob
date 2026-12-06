import {
  ImportProgressSchema,
  ImportReceiptSchema,
  ImportReviewViewSchema,
  ImportStartedSchema,
  type ImportSubmissionSchema,
  type ManualImportSchema,
} from "@daijob/core/schema";
import type { z } from "zod";
import { apiRequest, jsonRequest } from "../../lib/api-request.ts";

export const reviewPath = (id: string) => `/facts/import/${encodeURIComponent(id)}`;
export const sourceFilePath = (id: string, revision = 1) =>
  `/api/sources/${encodeURIComponent(id)}/original?revision=${revision}`;

const path = (id: string) => `/imports/${encodeURIComponent(id)}`;
export function startImport(input: string | File[], signal: AbortSignal) {
  if (typeof input === "string")
    return apiRequest(
      "/imports",
      ImportStartedSchema,
      jsonRequest("POST", { text: input }, signal),
    );
  const body = new FormData();
  for (const file of input) body.append("files", file);
  return apiRequest("/imports", ImportStartedSchema, { method: "POST", body, signal });
}
export const cancelImport = (id: string, signal: AbortSignal) =>
  apiRequest(`${path(id)}/cancel`, ImportProgressSchema, { method: "POST", signal });
export const retryImport = (id: string, signal: AbortSignal) =>
  apiRequest(`${path(id)}/retry`, ImportStartedSchema, { method: "POST", signal });
export const refreshReview = (id: string, signal: AbortSignal) =>
  apiRequest(`${path(id)}/refresh`, ImportReviewViewSchema, { method: "POST", signal });
export const readImport = (id: string, signal: AbortSignal) =>
  apiRequest(path(id), ImportReviewViewSchema, { signal });
export const submitImport = (
  id: string,
  body: z.infer<typeof ImportSubmissionSchema>,
  signal: AbortSignal,
) => apiRequest(`${path(id)}/submit`, ImportReceiptSchema, jsonRequest("POST", body, signal));
export const addManualFact = (
  id: string,
  body: z.infer<typeof ManualImportSchema>,
  signal: AbortSignal,
) => apiRequest(`${path(id)}/manual`, ImportReviewViewSchema, jsonRequest("POST", body, signal));
export const eventsPath = (id: string) => `/api${path(id)}/events`;
