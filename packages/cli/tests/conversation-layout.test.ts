import { expect, test } from "vite-plus/test";
import { createConversationLines } from "../src/tui/conversation-layout.js";

test("wraps long Chinese and Emoji conversation text by terminal display width", () => {
  const lines = createConversationLines(
    [
      {
        id: "turn-1",
        input: "中文👨‍💻输入",
        response: "这是一段需要在窄终端中换行的中文回复",
        status: "completed",
      },
    ],
    10,
  );

  expect(lines.map((line) => line.text)).toEqual([
    "你：中文👨‍💻",
    "输入",
    "daijob：这",
    "是一段需要",
    "在窄终端中",
    "换行的中文",
    "回复",
    "",
  ]);
});
