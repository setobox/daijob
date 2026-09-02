import type { Model, ModelRequest } from "@daijob/model";
import { expect, test } from "vite-plus/test";
import { createProfileOrganizer, ProfileError } from "../src/profiles/index.js";

const markdown = `# 张三

## 基本信息
张三
## 求职目标
TypeScript 工程师
## 核心优势
TypeScript
## 工作经历
无
## 项目经历
无
## 技能
TypeScript
## 教育经历
无
## 求职偏好
无
## 补充信息
无`;

function createTextModel(text: string) {
  const requests: ModelRequest[] = [];
  const model: Model = {
    stream(request) {
      requests.push(request);
      return {
        textStream: (async function* stream() {
          yield text;
        })(),
        text: Promise.resolve(text),
      };
    },
  };
  return { model, requests };
}

test("organizes a resume into the required profile template without permitting fabrication", async () => {
  const { model, requests } = createTextModel(
    JSON.stringify({ name: "张三", targetRole: "TypeScript 工程师", markdown }),
  );
  const organizer = createProfileOrganizer(model);

  await expect(
    organizer.organize({ resumeText: "张三，TypeScript", templateMarkdown: markdown }),
  ).resolves.toEqual({ name: "张三", targetRole: "TypeScript 工程师", markdown });
  expect(requests[0]?.system).toContain("不推测、不补全");
  expect(requests[0]?.messages[0]?.content).toContain("简历原文");
});

test("rejects model output that omits required profile sections", async () => {
  const { model } = createTextModel(
    JSON.stringify({ name: "张三", targetRole: "工程师", markdown: "# 张三" }),
  );

  await expect(
    createProfileOrganizer(model).organize({ resumeText: "张三", templateMarkdown: markdown }),
  ).rejects.toBeInstanceOf(ProfileError);
});
