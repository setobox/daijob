import type { Model, ModelRequest } from "@daijob/model";
import { expect, test } from "vite-plus/test";
import { createResumeGenerator } from "../src/resumes/index.js";

test("generates a targeted resume with explicit factual safety constraints", async () => {
  const requests: ModelRequest[] = [];
  const model: Model = {
    stream(request) {
      requests.push(request);
      return {
        textStream: (async function* empty() {})(),
        text: Promise.resolve("```markdown\n# 档案甲\n\n## 技能\nTypeScript\n```"),
      };
    },
  };
  const generator = createResumeGenerator(model);

  expect(
    await generator.generate({
      profileMarkdown: "# 档案甲\n技能：TypeScript",
      jobContext: "岗位：岗位名称\n要求：TypeScript",
    }),
  ).toBe("# 档案甲\n\n## 技能\nTypeScript\n");
  expect(requests[0]?.system).toContain(
    "不得虚构公司、项目、技术、学历、年限、职责、指标或成果数据",
  );
  expect(requests[0]?.messages[0]).toMatchObject({
    content: expect.stringContaining("目标 JD"),
  });
});

test("edits from the existing resume and includes the user's exact instructions", async () => {
  const requests: ModelRequest[] = [];
  const model: Model = {
    stream(request) {
      requests.push(request);
      return {
        textStream: (async function* empty() {})(),
        text: Promise.resolve("# 修改后简历"),
      };
    },
  };
  const generator = createResumeGenerator(model);

  await generator.edit({
    profileMarkdown: "真实个人信息",
    resumeMarkdown: "# 原简历",
    instructions: "把项目经历放到前面，不增加事实",
  });

  expect(requests[0]?.messages[0]).toMatchObject({
    content: expect.stringMatching(/把项目经历放到前面，不增加事实[\s\S]*# 原简历/u),
  });
});
