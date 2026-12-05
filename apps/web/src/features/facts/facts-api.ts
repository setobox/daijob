import {
  FactEntrySchema,
  FactLibrarySchema,
  FactSearchSchema,
  FactSourceSchema,
  type FactDraft,
  type FactEntry,
} from "@daijob/core/schema";
import { z } from "zod";

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export class FactRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api${path}`, init);
  const body: unknown = await response.json();
  if (!response.ok) {
    const error = errorSchema.safeParse(body);
    if (error.success) throw new FactRequestError(error.data.error.code, error.data.error.message);
    throw new Error("请求失败");
  }
  return schema.parse(body);
}

export const libraryKey = ["fact-library"];
export const searchKey = ["fact-search"];
export const readLibrary = (signal: AbortSignal) =>
  request("/profile?view=editor", FactLibrarySchema, { signal });
export const readFact = (id: string, signal: AbortSignal) =>
  request(`/profile/facts/${encodeURIComponent(id)}`, FactEntrySchema, { signal });
export const findFacts = (q: string, offset: number, signal: AbortSignal) =>
  request(
    `/profile/search?${new URLSearchParams({ q, offset: String(offset) })}`,
    FactSearchSchema,
    {
      signal,
    },
  );
export function readSource(entry: FactEntry, index: number, signal: AbortSignal) {
  const citation = entry.fact.sources[index];
  if (!citation) throw new Error("找不到来源引用");
  const params = new URLSearchParams({
    revision: String(citation.source.revision),
    factId: entry.fact.id,
    factRevision: String(entry.fact.revision),
    citation: String(index),
  });
  return request(`/sources/${encodeURIComponent(citation.source.id)}?${params}`, FactSourceSchema, {
    signal,
  });
}

export type FactChange = { id: string; current: FactEntry | null } & (
  | { kind: "save"; draft: FactDraft }
  | { kind: "archive" }
  | { kind: "restore"; target: FactEntry }
);

export function writeFact(change: FactChange) {
  const expectedRevision = change.current?.fact.revision ?? null;
  const path = `/profile/facts/${encodeURIComponent(change.id)}`;
  const send = (path: string, method: "POST" | "PATCH", body: object) =>
    request(path, FactEntrySchema, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expectedRevision, ...body }),
    });
  if (change.kind === "archive") return send(`${path}/archive`, "POST", {});
  if (change.kind === "restore")
    return send(`${path}/undo`, "POST", { targetRevision: change.target.fact.revision });
  return change.current
    ? send(path, "PATCH", { draft: change.draft })
    : send("/profile/facts", "POST", { id: change.id, draft: change.draft });
}
