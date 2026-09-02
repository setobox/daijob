import { z } from "zod";

export const profileSectionNames = [
  "基本信息",
  "求职目标",
  "核心优势",
  "工作经历",
  "项目经历",
  "技能",
  "教育经历",
  "求职偏好",
  "补充信息",
] as const;

export const profileDraftSchema = z.strictObject({
  name: z.string().trim().min(1, "姓名不能为空").max(100),
  targetRole: z.string().trim().min(1, "目标岗位不能为空").max(100),
  markdown: z
    .string()
    .trim()
    .min(20, "个人信息 Markdown 内容过短")
    .refine(
      (markdown) => profileSectionNames.every((section) => markdown.includes(`## ${section}`)),
      "个人信息 Markdown 缺少模板要求的章节",
    ),
});

export type ProfileDraft = z.infer<typeof profileDraftSchema>;

export interface ExtractedResume {
  format: "md" | "txt" | "pdf" | "docx";
  path: string;
  text: string;
}
