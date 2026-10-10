export const taskEntries = [
  {
    title: "分析职位",
    introduction:
      "请粘贴职位描述，也可以提供本地 JD 文件路径。我会结合你的资料分析职位；如果还没有资料，请提供本地简历路径。",
  },
  {
    title: "优化简历",
    introduction:
      "请告诉我希望优化什么，并提供本地简历路径；如果已导入资料，可以直接描述修改目标。针对某个职位优化时，请同时提供 JD。",
  },
  {
    title: "准备面试",
    introduction:
      "请提供目标职位的 JD，并告诉我想重点准备哪些内容。我会结合已确认的个人资料整理准备重点。",
  },
  {
    title: "回复 HR",
    introduction:
      "请粘贴 HR 的原话与职位 JD。我会结合你的个人资料起草回复；如果尚未导入资料，请提供本地简历路径。",
  },
] as const;

export function displayTitle(title: string): string {
  return title === "通用 Agent" ? "自由对话" : title;
}
export { inputTitle } from "../sessions/task-title.js";
