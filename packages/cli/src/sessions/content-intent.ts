import type { SessionContentKind } from "../domain/index.js";

export type JobSearchIntentKind =
  | "greeting"
  | "recruiter-reply"
  | "resume-advice"
  | "resume-generate"
  | "resume-edit"
  | "introduction"
  | "interview-preparation"
  | "mock-interview";

export interface JobSearchIntent {
  kind: JobSearchIntentKind;
  contentKind?: SessionContentKind;
  requiresProfile: boolean;
  requiresJob: boolean;
  hasInlineJd: boolean;
}

const missingResultPattern =
  /(?:请先|请提供|请补充|还需要|尚未|缺少|无法生成|不能生成).{0,40}(?:个人信息|简历|JD|职位描述|材料|经历|项目|匹配信息)/iu;

export function detectJobSearchIntent(input: string): JobSearchIntent | undefined {
  const normalized = input.trim();
  const hasInlineJd = /(?:\bJD\b|职位描述|岗位描述)\s*(?::|：|如下|内容如下|是)/iu.test(normalized);
  const base = { requiresProfile: true, hasInlineJd } as const;

  if (/模拟面试/iu.test(normalized) && !/(?:不|不要|无需|别).{0,4}模拟面试/iu.test(normalized)) {
    return { ...base, kind: "mock-interview", requiresJob: true };
  }
  if (/自我介绍/iu.test(normalized)) {
    return {
      ...base,
      kind: "introduction",
      contentKind: "introduction",
      requiresJob: true,
    };
  }
  if (/面试准备|面试.{0,12}(?:考点|问题|准备)|(?:考点|问题).{0,12}面试/iu.test(normalized)) {
    return {
      ...base,
      kind: "interview-preparation",
      contentKind: "interview-preparation",
      requiresJob: true,
    };
  }
  if (
    /(?:HR|招聘者|猎头).{0,100}(?:怎么回|怎么回复|如何回复|回复)|(?:怎么回|怎么回复|如何回复).{0,100}(?:HR|招聘者|猎头)/iu.test(
      normalized,
    )
  ) {
    return {
      ...base,
      kind: "recruiter-reply",
      contentKind: "recruiter-reply",
      requiresJob: true,
    };
  }
  if (/怎么(?:发起)?沟通|如何(?:发起)?沟通|开场白|打招呼|联系\s*HR/iu.test(normalized)) {
    return { ...base, kind: "greeting", contentKind: "greeting", requiresJob: true };
  }
  if (
    /简历.{0,12}(?:怎么改|如何改|适配建议)|(?:怎么改|如何改|适配).{0,12}简历/iu.test(normalized)
  ) {
    return { ...base, kind: "resume-advice", requiresJob: true };
  }
  if (
    /修改后的简历|生成.{0,12}简历|简历.{0,12}(?:生成|输出).{0,8}(?:md|markdown)?/iu.test(normalized)
  ) {
    return {
      ...base,
      kind: "resume-generate",
      requiresJob: /(?:适配|定向|针对).{0,12}简历|简历.{0,12}(?:适配|定向|针对)/iu.test(normalized),
    };
  }
  if (/(?:修改|编辑).{0,12}(?:已有|当前|这份)?简历/iu.test(normalized)) {
    return { ...base, kind: "resume-edit", requiresJob: false };
  }
  return undefined;
}

export function isCompletedContentResult(text: string): boolean {
  const normalized = text.trim();
  return normalized.length >= 20 && !missingResultPattern.test(normalized);
}

export function contentTitle(kind: SessionContentKind): string {
  const titles: Record<SessionContentKind, string> = {
    jd: "JD",
    greeting: "沟通话术",
    "recruiter-reply": "HR 回复",
    introduction: "一分钟自我介绍",
    "interview-preparation": "面试准备",
    resume: "简历",
    other: "其他内容",
  };
  return titles[kind];
}
