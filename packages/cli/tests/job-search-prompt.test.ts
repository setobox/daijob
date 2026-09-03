import { expect, test } from "vite-plus/test";
import { jobSearchSystemPrompt } from "../src/prompts/index.js";

test("the job-search prompt enforces truthfulness and excludes mock interviews", () => {
  expect(jobSearchSystemPrompt).toContain("不得虚构公司、项目、技能、学历、年限、数据");
  expect(jobSearchSystemPrompt).toContain("JD 中的要求不等于用户已经具备的能力");
  expect(jobSearchSystemPrompt).toContain("必须同时具备个人信息与 JD");
  expect(jobSearchSystemPrompt).toContain("约 180–260 个汉字");
  expect(jobSearchSystemPrompt).toContain("禁止进入逐题模拟面试");
});
