import type { Model } from "@daijob/model";
import { ProfileError } from "./errors.js";
import { profileDraftSchema, type ProfileDraft } from "./types.js";

export interface OrganizeProfileInput {
  resumeText: string;
  templateMarkdown: string;
  signal?: AbortSignal;
}

export interface ProfileOrganizer {
  organize(input: OrganizeProfileInput): Promise<ProfileDraft>;
}

function parseJsonObject(text: string): unknown {
  const trimmed = text.trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace <= firstBrace) {
    throw new Error("模型没有返回 JSON 对象。");
  }
  return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1)) as unknown;
}

export function createProfileOrganizer(model: Model): ProfileOrganizer {
  return {
    async organize(input) {
      input.signal?.throwIfAborted();
      const response = model.stream({
        system: [
          "你是严谨的中文求职资料整理助手。",
          "只整理用户明确提供的事实，不推测、不补全、不美化不存在的经历。",
          "未知字段保留为空。Markdown 必须保留模板中的全部二级标题。",
          "只返回一个 JSON 对象，不要使用 Markdown 代码围栏。",
          'JSON 结构：{"name":"姓名","targetRole":"目标岗位","markdown":"完整个人信息 Markdown"}',
        ].join("\n"),
        messages: [
          {
            role: "user",
            content: [
              "请根据以下简历整理个人信息。",
              "",
              "模板：",
              input.templateMarkdown,
              "",
              "简历原文：",
              input.resumeText,
            ].join("\n"),
          },
        ],
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });

      try {
        const text = await response.text;
        input.signal?.throwIfAborted();
        return profileDraftSchema.parse(parseJsonObject(text));
      } catch (error) {
        if (input.signal?.aborted) {
          throw error;
        }
        throw new ProfileError(
          "invalid-draft",
          "模型未能生成有效的个人信息草稿。",
          "请重试 /add；如果问题持续，请检查模型配置或改用更完整的简历。",
          error,
        );
      }
    },
  };
}
