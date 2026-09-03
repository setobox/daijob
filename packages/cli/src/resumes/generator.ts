import type { Model } from "@daijob/model";

export interface ResumeGenerationInput {
  profileMarkdown: string;
  jobContext?: string;
  signal?: AbortSignal;
}

export interface ResumeEditInput extends ResumeGenerationInput {
  resumeMarkdown: string;
  instructions: string;
}

export interface ResumeGenerator {
  generate(input: ResumeGenerationInput): Promise<string>;
  edit(input: ResumeEditInput): Promise<string>;
}

function cleanMarkdown(text: string): string {
  const trimmed = text.trim();
  const withoutFence = trimmed.match(/^```(?:markdown|md)?\s*([\s\S]*?)\s*```$/iu)?.[1] ?? trimmed;
  if (!withoutFence.trim()) {
    throw new Error("模型没有返回简历内容。");
  }
  return `${withoutFence.trim()}\n`;
}

const safetyRules = [
  "只允许使用个人信息或现有简历中明确存在的事实。",
  "不得虚构公司、项目、技术、学历、年限、职责、指标或成果数据。",
  "可以调整结构和措辞，但不能把 JD 要求改写成候选人已经具备的能力。",
  "信息不足时保留原有事实或省略，不使用方括号占位符。",
  "只输出完整 Markdown 简历，不要解释，不要使用代码围栏。",
].join("\n");

export function createResumeGenerator(model: Model): ResumeGenerator {
  async function run(system: string, content: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const response = model.stream({
      system: `${system}\n${safetyRules}`,
      messages: [{ role: "user", content }],
      ...(signal === undefined ? {} : { signal }),
    });
    const markdown = cleanMarkdown(await response.text);
    signal?.throwIfAborted();
    return markdown;
  }

  return {
    generate(input) {
      return run(
        input.jobContext
          ? "你是严谨的中文定向简历编辑。突出与目标岗位直接相关的真实证据，并保持信息完整、便于招聘者阅读。"
          : "你是严谨的中文简历编辑。将个人信息整理成结构清晰、可直接使用的通用简历。",
        [
          "个人信息：",
          input.profileMarkdown,
          ...(input.jobContext ? ["", "目标 JD：", input.jobContext] : []),
        ].join("\n"),
        input.signal,
      );
    },
    edit(input) {
      return run(
        "你是严谨的中文简历编辑。按用户指令修改现有简历，同时用个人信息核验每一项事实。",
        [
          "修改要求：",
          input.instructions,
          "",
          "个人信息：",
          input.profileMarkdown,
          ...(input.jobContext ? ["", "目标 JD：", input.jobContext] : []),
          "",
          "现有简历：",
          input.resumeMarkdown,
        ].join("\n"),
        input.signal,
      );
    },
  };
}
