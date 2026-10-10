import { randomUUID } from "node:crypto";
import { TaskSchema, type Task, type TaskEvent } from "./contracts.ts";
import { cancelTask, receiveTaskEvent, restoreTask } from "./lifecycle.ts";
import type { ExecutionMetadata } from "./execution.ts";

export type Demo = { task: Task; text: string; execution?: ExecutionMetadata | undefined };
export const demoChunks = [
  "这是本地模拟流式输出。\n",
  ...Array.from(
    { length: 24 },
    (_, i) => `第 ${i + 1} 行：中文与 emoji 👩‍💻，可滚动查看，输入和焦点保持不变。\n`,
  ),
];
export function createDemo(): Demo {
  return {
    text: "",
    task: TaskSchema.parse({
      id: randomUUID(),
      revision: 1,
      kind: "task",
      purpose: "conversation",
      owner: { sessionId: "local-demo", workspace: { kind: "general" } },
      inputs: [],
      provider: {
        config: { id: "local-simulation", revision: 1 },
        type: "openai-compatible",
        model: "local-simulation-no-network",
        capabilities: {
          streaming: "supported",
          structuredOutput: "unsupported",
          cancellation: "supported",
        },
      },
      attemptId: randomUUID(),
      previousAttemptIds: [],
      lastSequence: 0,
      state: { status: "queued" },
    }),
  };
}
export function advanceDemo(demo: Demo): Demo {
  const { task } = demo;
  const identity = { taskId: task.id, attemptId: task.attemptId, sequence: task.lastSequence + 1 };
  const chunk = demoChunks[task.lastSequence - 1];
  const event: TaskEvent =
    task.state.status === "queued"
      ? { ...identity, type: "started" }
      : chunk !== undefined
        ? { ...identity, type: "progress", text: chunk }
        : {
            ...identity,
            type: "succeeded",
            result: { kind: "message", id: `${task.id}-message`, revision: 1 },
          };
  const decision = receiveTaskEvent(task, event, []);
  return {
    task: decision.task,
    text: decision.accepted && event.type === "progress" ? demo.text + event.text : demo.text,
  };
}
export function cancelDemo(demo: Demo): Demo {
  return { ...demo, task: cancelTask(demo.task) };
}
export function failDemo(demo: Demo): Demo {
  const { task } = demo;
  return {
    ...demo,
    task: receiveTaskEvent(
      task,
      {
        taskId: task.id,
        attemptId: task.attemptId,
        sequence: task.lastSequence + 1,
        type: "failed",
        code: "provider-error",
      },
      [],
    ).task,
  };
}
/** Simulate restoring an unfinished execution; no persistence or restart is implied. */
export function interruptDemo(demo: Demo): Demo {
  return { ...demo, task: restoreTask(demo.task) };
}
