import { Box, Text } from "ink";
import type { Demo } from "../features/tasks/demo.ts";
import { layoutText, plainText } from "./editor.ts";
import { clamp, type Rect } from "./layout.ts";
import { useColors } from "./surface.tsx";

export type ConversationView = { mode: "auto" | "reading" | "collapsed"; top: number | null };
export const emptyConversationView = (): ConversationView => ({ mode: "collapsed", top: null });
const phases = {
  connecting: "连接中",
  receiving: "接收回复",
  validating: "校验结果",
  completed: "已完成",
  failed: "失败",
  cancelled: "已停止",
  timeout: "超时",
  expired: "已过期",
  interrupted: "已中断",
};
export const demoStatus = (demo: Demo | null) =>
  !demo
    ? "尚未开始"
    : {
        queued: "等待",
        running: "生成中",
        succeeded: "已完成",
        failed: "失败",
        interrupted: "已中断",
        cancelled: "已停止",
        expired: "已过期",
      }[demo.task.state.status];
export function splitConversation(rect: Rect, expanded: boolean) {
  const business = { ...rect, height: expanded ? Math.ceil((rect.height - 1) / 2) : rect.height };
  const divider = { ...rect, y: rect.y + business.height, height: 1 };
  const conversation = {
    ...rect,
    y: divider.y + 1,
    height: expanded ? Math.floor((rect.height - 1) / 2) : 0,
  };
  return { business, divider, conversation };
}
export function conversationLines(demo: Demo | null, messages: readonly string[], width: number) {
  const text = [
    ...messages.map((text) => `› ${text}`),
    demo
      ? `${demo.execution ? `真实任务 · ${phases[demo.execution.phase]} · ${(demo.execution.elapsedMs / 1000).toFixed(1)} 秒` : "本地模拟"} · ${demoStatus(demo)}\n${demo.execution && demo.task.state.status === "succeeded" ? "" : demo.text}`
      : "尚无回复；未配置模型。",
  ].join("\n\n");
  return layoutText(plainText(text).trimEnd(), width).lines;
}
export function Conversation({
  demo,
  messages,
  rect,
  view,
}: {
  demo: Demo | null;
  messages: readonly string[];
  rect: Rect;
  view: ConversationView;
}) {
  const colors = useColors();
  const lines = conversationLines(demo, messages, rect.width);
  const maxTop = Math.max(0, lines.length - rect.height);
  const top = view.top === null ? maxTop : clamp(view.top, maxTop);
  return (
    <Box height={rect.height} width={rect.width} flexDirection="column" overflow="hidden">
      <Text {...(colors.muted ? { color: colors.muted } : {})}>
        {lines.slice(top, top + rect.height).join("\n")}
      </Text>
    </Box>
  );
}
