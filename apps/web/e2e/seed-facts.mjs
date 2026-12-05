import { ProfileStore } from "@daijob/core";

export function seedFacts(home) {
  const store = new ProfileStore(home);
  const evidence = "负责运营工作台的前端架构，将关键页面加载时间从 2.8 秒缩短到 1.6 秒。";
  try {
    const text = [
      "沈栖 · 职业经历",
      "杭州｜前端开发",
      "",
      "浮光云科｜资深前端工程师｜2021.03 – 至今",
      evidence,
      "维护跨团队组件库，统一表单校验和无障碍键盘操作。",
      "",
      "北岸互联｜前端工程师｜2018.07 – 2021.02",
      "迭代面向商户的后台管理页面。",
    ].join("\n");
    const source = store.saveSource({
      id: "resume-text",
      revision: 1,
      kind: "source",
      origin: { kind: "file", filename: "沈栖-履历.txt", format: "txt" },
      text,
    });
    const start = text.indexOf(evidence);
    store.applyProfileChange({
      id: "first-employment",
      expectedRevision: null,
      status: "active",
      content: {
        type: "employment",
        formatVersion: 2,
        employer: "浮光云科",
        role: "资深前端工程师",
        department: "产品工程部",
        period: { start: "2021-03", current: true },
        responsibilities: [
          { id: "architecture", text: evidence },
          { id: "library", text: "维护跨团队组件库，统一表单校验和无障碍键盘操作。" },
        ],
      },
      sources: [
        {
          source: { id: source.id, revision: source.revision },
          start,
          end: start + evidence.length,
          quote: evidence,
        },
      ],
    });
    const facts = [
      { type: "personal", field: "name", value: "沈栖" },
      { type: "personal", field: "location", value: "杭州" },
      { type: "personal", field: "targetRole", value: "资深前端工程师" },
      {
        type: "employment",
        employer: "北岸互联",
        role: "前端工程师",
        period: { start: "2018-07", end: "2021-02" },
        responsibilities: [
          { id: "iterations", text: "迭代面向商户的后台管理页面，参与从需求评审到上线的交付。" },
        ],
        achievements: [{ id: "testing", text: "为高频业务补充端到端测试，降低发版回归成本。" }],
      },
      {
        type: "project",
        name: "运营工作台",
        role: "前端负责人",
        period: { start: "2023-04", end: "2024-08" },
        descriptions: [{ id: "dashboard", text: "整合任务、审批和数据看板，支持多团队协作。" }],
        achievements: [
          {
            id: "layout",
            text: "拆分页面数据请求与交互模块，建立可复用的工作台布局。",
            attribution: "personal",
          },
        ],
      },
      {
        type: "project",
        name: "前端组件库",
        role: "主要维护者",
        period: { start: "2021-08", end: "2023-02" },
        descriptions: [
          { id: "components", text: "维护 28 个业务组件和交互规范，覆盖表格、弹层和键盘导航。" },
        ],
      },
      {
        type: "skill",
        name: "TypeScript",
        level: "proficient",
        selfAssessment: "业务架构与公共库类型设计",
      },
      { type: "skill", name: "React", level: "proficient", selfAssessment: "组件库开发与性能分析" },
      {
        type: "education",
        name: "江海理工学院",
        degree: "本科",
        major: "软件工程",
        fullTime: true,
        period: { start: "2014-09", end: "2018-06" },
      },
    ];
    for (const fact of facts) store.saveManual({ formatVersion: 2, ...fact });
  } finally {
    store.close();
  }
}
