import type { Model } from "@daijob/model";
import { JobError } from "./errors.js";
import { jobAnalysisSchema, type JobAnalysis } from "./types.js";

export interface JobAnalyzer {
  analyze(jdText: string, options?: { signal?: AbortSignal }): Promise<JobAnalysis>;
}

function parseJsonObject(text: string): unknown {
  const firstBrace = text.indexOf("{");
  const lastBrace = text.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("模型没有返回 JSON 对象。");
  }
  return JSON.parse(text.slice(firstBrace, lastBrace + 1)) as unknown;
}

export function createJobAnalyzer(model: Model): JobAnalyzer {
  return {
    async analyze(jdText, options) {
      options?.signal?.throwIfAborted();
      const response = model.stream({
        system: [
          "你是严谨的中文职位信息整理助手。",
          "只从 JD 原文提取信息，不推测公司、岗位、技术或要求。",
          "原文未明确公司或岗位时，分别填写“未识别公司”或“未识别岗位”。",
          "只返回 JSON 对象，不使用 Markdown 代码围栏。",
          'JSON 结构：{"company":"公司","role":"岗位","techStack":[],"responsibilities":[],"requirements":[]}',
        ].join("\n"),
        messages: [{ role: "user", content: `请整理以下 JD：\n\n${jdText}` }],
        ...(options?.signal === undefined ? {} : { signal: options.signal }),
      });

      try {
        const text = await response.text;
        options?.signal?.throwIfAborted();
        return jobAnalysisSchema.parse(parseJsonObject(text));
      } catch (error) {
        if (options?.signal?.aborted) {
          throw error;
        }
        throw new JobError(
          "invalid-analysis",
          "模型未能生成有效的 JD 分析结果。",
          "请重试 /job；如果问题持续，请检查模型配置或补充更完整的 JD。",
          error,
        );
      }
    },
  };
}
