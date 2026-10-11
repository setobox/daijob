export const commands = [
  { id: "chat", label: "当前工作区对话" },
  { id: "me", label: "资料" },
  { id: "jobs", label: "岗位" },
  { id: "new-job", label: "新增岗位与独立对话" },
  { id: "analyze-jd", label: "拆解当前岗位 JD 要求" },
  { id: "requirements", label: "核对／编辑／补充岗位要求" },
  { id: "suggest", label: "生成当前岗位的结构化建议" },
  { id: "followup", label: "补充当前岗位的事实缺口" },
  { id: "followup-manual", label: "手动整理补充回答（无需模型）" },
  { id: "return-suggestions", label: "跳过补充，返回原岗位建议" },
  { id: "review-jd", label: "核对当前岗位的识别文字" },
  { id: "general", label: "返回通用工作区" },
  { id: "resume", label: "简历列表、手动选材与编排" },
  { id: "settings", label: "设置" },
  { id: "clear-history", label: "清除所有输入历史" },
  { id: "save-session", label: "重试保存会话" },
  { id: "import", label: "导入 TXT／Markdown／图片文件路径" },
  { id: "extract", label: "提取当前文字／图片资料（先选择用途）" },
  { id: "propose", label: "基于当前输入提议资料或简历表达修改" },
  { id: "plan", label: "打开或继续当前审阅计划" },
  { id: "review-extraction", label: "审阅最近提取候选的修改计划" },
  { id: "organize-import", label: "手动整理当前文字原文（无需模型）" },
  { id: "model", label: "编辑模型配置" },
  { id: "personal", label: "新增基本信息" },
  { id: "employment", label: "新增任职" },
  { id: "project", label: "新增项目实践" },
  { id: "skill", label: "新增技能自评" },
  { id: "education", label: "新增教育经历" },
  { id: "certificate", label: "新增资格证书" },
  { id: "edit", label: "编辑选中资料" },
  { id: "demo-panel", label: "交互面板测试（本地模拟）" },
  { id: "demo-revise", label: "讨论后生成新版测试计划（本地模拟）" },
  { id: "demo", label: "模拟流式输出" },
  { id: "demo-send", label: "以当前草稿测试全文发送（本地模拟）" },
  { id: "demo-fail", label: "当前模拟任务失败（不联网）" },
  { id: "demo-interrupt", label: "当前模拟任务中断（不重启）" },
  { id: "cancel", label: "停止当前任务" },
  { id: "retry", label: "显式重试原输入与配置快照" },
  { id: "help", label: "快捷键帮助" },
  { id: "quit", label: "退出" },
] as const;
export type CommandId = (typeof commands)[number]["id"];
export function matchingCommands(text: string) {
  return commands.filter((command) => command.id.startsWith(text.replace(/^\//, "").trim()));
}
export type Region = "list" | "detail" | "input";
export function nextRegion(region: Region, backward: boolean): Region {
  const regions: Region[] = ["list", "detail", "input"];
  return regions[(regions.indexOf(region) + (backward ? 2 : 1)) % 3] ?? "list";
}
