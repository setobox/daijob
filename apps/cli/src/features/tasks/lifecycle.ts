import { inputsAreCurrent, type InputSnapshot } from "../../domain/revisions.ts";
import { TaskSchema, resultMatchesPurpose, type Task, type TaskEvent } from "./contracts.ts";

const isActive = (task: Task): boolean => ["queued", "running"].includes(task.state.status);

function setState(task: Task, state: Task["state"], lastSequence = task.lastSequence): Task {
  return TaskSchema.parse({ ...task, revision: task.revision + 1, state, lastSequence });
}

export type TaskEventDecision = { task: Task; accepted: boolean };

/** Only accepted events may contribute stream text or publish a result to the owning workspace. */
export function receiveTaskEvent(
  task: Task,
  event: TaskEvent,
  currentInputs: InputSnapshot,
): TaskEventDecision {
  const ignored = { task, accepted: false };
  if (
    event.taskId !== task.id ||
    event.attemptId !== task.attemptId ||
    event.sequence <= task.lastSequence ||
    !isActive(task)
  )
    return ignored;
  if (!inputsAreCurrent(task.inputs, currentInputs))
    return { task: expireTask(task), accepted: false };
  if (event.type === "started") {
    return task.state.status === "queued"
      ? { task: setState(task, { status: "running" }, event.sequence), accepted: true }
      : ignored;
  }
  // Request setup may fail before the stream has started.
  if (event.type === "failed")
    return {
      task: setState(task, { status: "failed", code: event.code }, event.sequence),
      accepted: true,
    };
  if (task.state.status !== "running") return ignored;
  if (event.type === "progress")
    return { task: setState(task, task.state, event.sequence), accepted: true };
  if (!resultMatchesPurpose(task.purpose, event.result)) {
    return {
      task: setState(task, { status: "failed", code: "invalid-result" }, event.sequence),
      accepted: false,
    };
  }
  return {
    task: setState(task, { status: "succeeded", result: event.result }, event.sequence),
    accepted: true,
  };
}

export function cancelTask(task: Task): Task {
  return isActive(task) ? setState(task, { status: "cancelled" }) : task;
}

export function restoreTask(task: Task): Task {
  return isActive(task) ? setState(task, { status: "interrupted" }) : task;
}

export function expireTask(task: Task): Task {
  if (task.state.status === "succeeded") {
    return setState(task, { status: "expired", previousResult: task.state.result });
  }
  return isActive(task) ? setState(task, { status: "expired" }) : task;
}

/** Explicit user retry only. Caller supplies a new execution ID and reviewed input/config snapshots. */
export function retryTask(task: Task, next: Pick<Task, "attemptId" | "inputs" | "provider">): Task {
  if (!["failed", "cancelled", "interrupted", "expired"].includes(task.state.status)) {
    throw new Error("只有失败、取消、中断或过期的任务可以重试");
  }
  return TaskSchema.parse({
    ...task,
    attemptId: next.attemptId,
    inputs: next.inputs,
    provider: next.provider,
    revision: task.revision + 1,
    previousAttemptIds: [...task.previousAttemptIds, task.attemptId],
    lastSequence: 0,
    state: { status: "queued" },
  });
}
