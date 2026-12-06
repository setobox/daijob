import { setTimeout } from "node:timers/promises";
import { ProfileStore } from "@daijob/core";
import { testProvider } from "./import-fixture.ts";

export function seedImports(directory) {
  const store = new ProfileStore(directory);
  try {
    store.saveProvider(testProvider);
    store.saveManual({
      type: "employment",
      employer: "Northwind Studio",
      role: "Frontend Engineer",
      description: "维护内部数据看板和跨团队前端规范。",
    });
  } finally {
    store.close();
  }
}

export async function* importProvider(request, signal) {
  const raw = request.instruction?.split("\n本次文本来源：").at(-1);
  const [source] = JSON.parse(raw);
  const project = source.text.match(/Field Notes [\w-]+/)?.[0];
  if (!project) throw new Error("测试 PDF 未包含项目名称");
  const projectLine = `${project}: built an offline-first documentation portal.`;
  const workLine = "Built a reusable component library for two product teams.";
  const skillLine = "Vue: maintained shared UI components and accessibility tests.";
  function candidate(id, content, quote) {
    const start = source.text.indexOf(quote);
    if (start < 0) throw new Error("测试原文与候选不匹配");
    return {
      id,
      content,
      reason: "原文明确描述了这项事实",
      support: "supported",
      sources: [
        {
          source: { id: source.id, revision: source.revision },
          start,
          end: start + quote.length,
          quote,
        },
      ],
    };
  }
  await setTimeout(300, undefined, { signal });
  yield { type: "delta", text: "{" };
  await setTimeout(900, undefined, { signal });
  yield {
    type: "result",
    result: {
      kind: "extraction",
      text: "识别完成",
      questions: [],
      transcriptions: [],
      candidates: [
        candidate(
          "work",
          {
            formatVersion: 2,
            type: "employment",
            employer: "Northwind Studio",
            role: "Frontend Engineer",
            responsibilities: [
              { id: "ui", text: "为两个产品团队搭建了可复用的组件库。", attribution: "personal" },
            ],
          },
          workLine,
        ),
        candidate(
          "project",
          { type: "project", name: project, contribution: "搭建支持离线浏览的文档门户。" },
          projectLine,
        ),
        candidate(
          "vue",
          { type: "skill", name: "Vue", selfAssessment: "维护共享组件和无障碍测试。" },
          skillLine,
        ),
      ],
    },
  };
}
