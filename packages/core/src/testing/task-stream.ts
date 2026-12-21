import { randomUUID } from "node:crypto";
import { TaskSchema, type Task, type TaskEvent } from "../tasks/contracts.ts";
import { cancelTask, receiveTaskEvent, restoreTask } from "../tasks/lifecycle.ts";
import type { ExecutionMetadata } from "../tasks/execution.ts";

export type StreamTask = { task: Task; text: string; execution?: ExecutionMetadata | undefined };
export const streamChunks = [
  "以下是本轮建议。\n",
  ...Array.from(
    { length: 24 },
    (_, i) => `第 ${i + 1} 行：中文与 emoji 👩‍💻，可滚动查看，输入和焦点保持不变。\n`,
  ),
];
export function createStreamTask(): StreamTask {
  return {
    text: "",
    task: TaskSchema.parse({
      id: randomUUID(),
      revision: 1,
      kind: "task",
      purpose: "conversation",
      owner: { sessionId: "stream-session", workspace: { kind: "general" } },
      inputs: [],
      provider: {
        config: { id: "offline", revision: 1 },
        type: "openai-compatible",
        model: "offline-stream",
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
export function advanceStreamTask(streamTask: StreamTask): StreamTask {
  const { task } = streamTask;
  const identity = { taskId: task.id, attemptId: task.attemptId, sequence: task.lastSequence + 1 };
  const chunk = streamChunks[task.lastSequence - 1];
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
    text:
      decision.accepted && event.type === "progress"
        ? streamTask.text + event.text
        : streamTask.text,
  };
}
export function cancelStreamTask(streamTask: StreamTask): StreamTask {
  return { ...streamTask, task: cancelTask(streamTask.task) };
}
export function failStreamTask(streamTask: StreamTask): StreamTask {
  const { task } = streamTask;
  return {
    ...streamTask,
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
export function interruptStreamTask(streamTask: StreamTask): StreamTask {
  return { ...streamTask, task: restoreTask(streamTask.task) };
}
