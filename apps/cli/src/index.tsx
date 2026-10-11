#!/usr/bin/env node
import { runTerminal } from "./terminal/session.tsx";
import { ProfileStore, dataDirectory } from "./features/profile/store.ts";

const help = `DAIJOB — 个人职业资料与 Markdown 简历定制

用法：daijob [--help] [--version] [--data-dir <目录>] [--rebuild-index]

交互终端：Tab/Shift+Tab 切换导航页，导航方向键立即切页；点击聚焦，滚轮就地滚动。
Ctrl+P 命令面板。Ctrl+A 全选输入，Ctrl+Backspace 删词；Ctrl+C 复制选区，无选区时退出。
输入可拖选、右键粘贴；整页复制用 Shift+拖选及终端复制。输入上下键：逻辑行 → 历史 → 区域。
聊天 Enter 发送，Shift+Enter / Ctrl+J 换行；表单 Ctrl+S 保存。
长粘贴折叠但保留全文，Ctrl+O 展开；未配置模型时保留输入。
粘贴图片／TXT／Markdown 文件路径，或 /import "路径"；多图保存托管副本。
纯截图若宿主不产生输入事件请改用图片路径；WSL／容器需要当前环境可读路径。
会话、主聊天草稿、JD 草稿、面板进度和输入历史可重开；/clear-history 清除输入历史。
/jobs 岗位列表，/new-job 新增独立工作区；文字 JD 无需模型，Ctrl+S 核对保存。
/analyze-jd 拆解已保存 JD；/requirements 核对、编辑、补充并统一确认岗位要求。
/review-jd 核对岗位识别文字后保存 JD；/chat 当前工作区对话，/general 返回通用工作区。
/model 编辑模型配置，Ctrl+S 保存；凭据只填环境变量名，支持 OpenAI-compatible 服务。
/extract 提取当前文字或图片；纯图片先确认用途，图片能力需明确支持。
/propose 生成资料修改计划，/plan 审阅；接受、编辑、排除和讨论只改变计划。
/review-extraction 审阅提取候选，明确新建／合并／忽略；/organize-import 无模型手动整理文字原文。
汇总后“确认并更新个人资料”；重启恢复答案与编辑，再核对修订，不自动提交。
/resume 手动选材、排序、锁定及审阅岗位建议；最终汇总“确认并更新这份简历”。
预览 Ctrl+O 切换正文／Markdown，Ctrl+E 导出已确认简历；编辑或依据变化须重新确认。
导出填写已有目录完整路径和 .md 文件名；Ctrl+N 切换字段，Ctrl+S 导出，Esc 取消。
同名文件请改名；成功可复制最终路径。手动编排、确认、预览和导出无需模型。
/cancel 或 Ctrl+X 停止任务，/retry 显式按原快照创建新执行；重启不会自动请求。
无需 Provider 即可新增、编辑基本信息、任职、项目和技能自评。
/demo 仅模拟流式输出，不调用网络。
/demo-fail、/demo-interrupt 模拟当前任务失败或中断，保留部分输出。
/demo-panel 测试分题面板；/demo-revise 模拟讨论后新版，均不写业务资料。
数据目录：--data-dir > DAIJOB_DATA_DIR > ~/.daijob/tui
--rebuild-index 重建已确认资料索引后退出，可与 --data-dir 配合；无需模型或 TTY。
无维护参数时，非 TTY 只输出帮助，不打开数据库。
`;

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    process.stdout.write(help);
    return;
  }
  if (args.includes("--version")) {
    process.stdout.write("0.1.0\n");
    return;
  }
  const rebuildIndex = args.includes("--rebuild-index");
  if (rebuildIndex) args.splice(args.indexOf("--rebuild-index"), 1);
  let directory: string | undefined;
  if (args.length) {
    if (
      args.length !== 2 ||
      args[0] !== "--data-dir" ||
      !args[1]?.trim() ||
      args[1].startsWith("--")
    ) {
      throw new Error("参数无效，请运行 daijob --help");
    }
    directory = args[1];
  }
  if (rebuildIndex) {
    const store = new ProfileStore(dataDirectory(directory));
    try {
      process.stdout.write(
        `已重建资料索引 · ${store.rebuildProfileIndex()} 条已确认且未归档资料\n`,
      );
    } finally {
      store.close();
    }
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stdout.write(help);
    return;
  }
  const store = new ProfileStore(dataDirectory(directory));
  try {
    await runTerminal(store);
  } finally {
    store.close();
  }
}
try {
  await main();
} catch (error) {
  process.stderr.write(`DAIJOB：${error instanceof Error ? error.message : "启动失败"}\n`);
  process.exitCode = 1;
}
