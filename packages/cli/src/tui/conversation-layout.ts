import stringWidth from "string-width";
import type { ConversationTurn } from "./state.js";

export interface ConversationLine {
  text: string;
  tone: "user" | "assistant" | "info" | "warning" | "error" | "blank";
}

const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function wrapText(text: string, width: number): string[] {
  const maximumWidth = Math.max(1, width);
  return text.split("\n").flatMap((paragraph) => {
    if (!paragraph) {
      return [""];
    }
    const lines: string[] = [];
    let line = "";
    let lineWidth = 0;
    for (const { segment } of graphemeSegmenter.segment(paragraph)) {
      const segmentWidth = stringWidth(segment);
      if (line && lineWidth + segmentWidth > maximumWidth) {
        lines.push(line);
        line = "";
        lineWidth = 0;
      }
      line += segment;
      lineWidth += segmentWidth;
    }
    lines.push(line);
    return lines;
  });
}

function appendWrapped(
  lines: ConversationLine[],
  text: string,
  width: number,
  tone: ConversationLine["tone"],
): void {
  lines.push(...wrapText(text, width).map((line) => ({ text: line, tone })));
}

export function createConversationLines(
  turns: readonly ConversationTurn[],
  width: number,
): ConversationLine[] {
  const lines: ConversationLine[] = [];
  for (const turn of turns) {
    if (turn.input) {
      appendWrapped(lines, `你：${turn.input}`, width, "user");
    }
    if (turn.response) {
      appendWrapped(lines, `daijob：${turn.response}`, width, "assistant");
    }
    if (turn.status === "running") {
      appendWrapped(lines, "正在生成回复…", width, "info");
    } else if (turn.status === "cancelled") {
      appendWrapped(lines, "请求已取消。", width, "warning");
    } else if (turn.status === "interrupted") {
      appendWrapped(lines, "上次回复已中断。", width, "warning");
    } else if (turn.status === "error") {
      appendWrapped(lines, `请求失败：${turn.error ?? "未知错误"}`, width, "error");
    }
    lines.push({ text: "", tone: "blank" });
  }
  return lines;
}
