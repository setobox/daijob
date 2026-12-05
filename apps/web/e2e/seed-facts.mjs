import { ProfileStore } from "@daijob/core";

export function seedFacts(home) {
  const store = new ProfileStore(home);
  const evidence = "负责工作台的日常维护，跟进使用反馈。";
  try {
    const text = [
      "档案 A · 职业经历",
      "杭州｜应用开发",
      "",
      "任职单位｜当前岗位｜2021.03 – 至今",
      evidence,
      "维护跨团队组件库，统一表单校验和无障碍键盘操作。",
      "",
      "原属单位｜岗位名称｜2018.07 – 2021.02",
      "迭代面向商户的后台管理页面。",
    ].join("\n");
    const source = store.saveSource({
      id: "resume-text",
      revision: 1,
      kind: "source",
      origin: { kind: "file", filename: "职业记录.txt", format: "txt" },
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
        employer: "任职单位",
        role: "当前岗位",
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
      { type: "personal", field: "name", value: "档案 A" },
      { type: "personal", field: "location", value: "杭州" },
      { type: "personal", field: "targetRole", value: "当前岗位" },
      {
        type: "employment",
        employer: "原属单位",
        role: "岗位名称",
        period: { start: "2018-07", end: "2021-02" },
        responsibilities: [
          { id: "iterations", text: "迭代面向商户的后台管理页面，参与从需求评审到上线的交付。" },
        ],
        achievements: [{ id: "testing", text: "为高频业务补充端到端测试，降低发版回归成本。" }],
      },
      {
        type: "project",
        name: "运营工作台",
        role: "项目负责人",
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
        name: "共享组件库",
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
        name: "毕业院校",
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
