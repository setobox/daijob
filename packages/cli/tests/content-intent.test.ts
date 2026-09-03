import { expect, test } from "vite-plus/test";
import { detectJobSearchIntent, isCompletedContentResult } from "../src/sessions/index.js";

test.each([
  ["看下这个 JD，怎么发起沟通。JD：前端工程师", "greeting", "greeting"],
  ["HR：最近考虑机会吗？我该怎么回复", "recruiter-reply", "recruiter-reply"],
  ["围绕这个简历和 JD，生成一分钟的自我介绍", "introduction", "introduction"],
  ["帮我整理这个岗位的面试准备和可能问题", "interview-preparation", "interview-preparation"],
  ["适配这家 JD，简历该怎么改", "resume-advice", undefined],
  ["生成修改后的简历 md", "resume-generate", undefined],
] as const)("classifies completed job-search intent: %s", (input, kind, contentKind) => {
  expect(detectJobSearchIntent(input)).toMatchObject({
    kind,
    ...(contentKind ? { contentKind } : {}),
  });
});

test("does not treat missing-material prompts as completed content", () => {
  expect(isCompletedContentResult("请先提供个人信息和 JD，我才能生成沟通话术。")).toBe(false);
  expect(
    isCompletedContentResult(
      "可直接发送：您好，我对贵司前端岗位很感兴趣，我做过真实的 CLI 项目，期待进一步沟通。",
    ),
  ).toBe(true);
});

test("distinguishes a mock-interview request from ordinary preparation", () => {
  expect(detectJobSearchIntent("现在开始模拟面试")?.kind).toBe("mock-interview");
  expect(detectJobSearchIntent("不要模拟面试，只整理面试准备")?.kind).toBe("interview-preparation");
});
