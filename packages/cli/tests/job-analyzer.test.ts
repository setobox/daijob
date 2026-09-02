import type { Model, ModelRequest } from "@daijob/model";
import { expect, test } from "vite-plus/test";
import { createJobAnalyzer, JobError } from "../src/jobs/index.js";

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

test("extracts company, role, stack, responsibilities, and requirements from JD", async () => {
  const analysis = {
    company: "示例科技",
    role: "TypeScript 工程师",
    techStack: ["TypeScript"],
    responsibilities: ["开发 CLI"],
    requirements: ["熟悉 Node.js"],
  };
  const { model, requests } = createTextModel(JSON.stringify(analysis));

  await expect(createJobAnalyzer(model).analyze("示例科技招聘 TypeScript 工程师")).resolves.toEqual(
    analysis,
  );
  expect(requests[0]?.system).toContain("不推测");
  expect(requests[0]?.messages[0]?.content).toContain("示例科技招聘");
});

test("rejects incomplete model analysis", async () => {
  const { model } = createTextModel(JSON.stringify({ company: "示例科技" }));
  await expect(createJobAnalyzer(model).analyze("JD")).rejects.toBeInstanceOf(JobError);
});
