import { InteractionPlanSchema, type InteractionPlan } from "../interaction/plan.ts";
export function reviewPlan(): InteractionPlan {
  return InteractionPlanSchema.parse({
    id: "profile-review",
    revision: 1,
    target: {
      kind: "profile",
      label: "个人资料",
      scope: "核对经历与技能",
    },
    questions: [
      {
        id: "purpose",
        kind: "single",
        title: "这次希望重点调整什么？",
        description: "单选；仅记录本轮方向。",
        required: true,
        inputs: [],
        options: [
          { id: "projects", label: "项目选择与排序", description: "突出与目标相关的既有经历" },
          { id: "wording", label: "技能与项目表述", description: "精简措辞，保持事实不变" },
          { id: "both", label: "两者都调整", description: "同时检查选材和表述" },
        ],
      },
      {
        id: "scope",
        kind: "multiple",
        title: "需要检查哪些部分？",
        description: "多选；补充说明单独保存。",
        required: true,
        inputs: [],
        options: [
          { id: "project", label: "项目贡献", description: "区分本人职责和团队成果" },
          { id: "skill", label: "技能自评", description: "不会当成已发生的项目实践" },
        ],
      },
      {
        id: "context",
        kind: "text",
        title: "补充本轮要求",
        description: "自填；不知道的事实无需补造。",
        required: true,
        inputs: [],
      },
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `change-${i + 1}`,
        kind: "change",
        title: `修改 ${i + 1}：精简项目表述`,
        description: "核对原句和修改后的表述。",
        required: true,
        inputs: [],
        before: `负责招聘平台 ${i + 1} 中的职位管理功能开发`,
        after: `开发招聘平台 ${i + 1} 的职位管理功能`,
        reason: "减少重复措辞，不新增事实",
        source: {
          label: `项目经历 ${i + 1} · 用户自述`,
          quote: `负责招聘平台 ${i + 1} 中的职位管理功能开发`,
        },
      })),
    ],
  });
}
