import { z } from "zod";

const summaryItemSchema = z.string().trim().min(1).max(500);

export const jobAnalysisSchema = z.strictObject({
  company: z.string().trim().min(1).max(200),
  role: z.string().trim().min(1).max(200),
  techStack: z.array(summaryItemSchema).max(50),
  responsibilities: z.array(summaryItemSchema).max(50),
  requirements: z.array(summaryItemSchema).max(50),
});

export const jobDraftSchema = z.strictObject({
  profileId: z.string().trim().min(1),
  jdMarkdown: z.string().trim().min(1).max(200_000),
  analysis: jobAnalysisSchema,
});

export type JobAnalysis = z.infer<typeof jobAnalysisSchema>;
export type JobDraft = z.infer<typeof jobDraftSchema>;

export interface ResolvedJobSource {
  kind: "text" | "file";
  text: string;
  path?: string;
}
