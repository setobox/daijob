import { expect, it } from "vite-plus/test";
import {
  advanceStreamTask,
  cancelStreamTask,
  createStreamTask,
  streamChunks,
  failStreamTask,
  interruptStreamTask,
} from "../testing/task-stream.ts";
it("completes the simulated task through the task lifecycle", () => {
  let streamTask = createStreamTask();
  for (let i = 0; i < streamChunks.length + 2; i++) streamTask = advanceStreamTask(streamTask);
  expect(streamTask.task.state.status).toBe("succeeded");
  expect(streamTask.text).toBe(streamChunks.join(""));
  expect(advanceStreamTask(streamTask)).toEqual(streamTask);
});
it.each([
  ["failed", failStreamTask],
  ["interrupted", interruptStreamTask],
] as const)("retains partial text and rejects late events after %s", (status, stop) => {
  const running = advanceStreamTask(advanceStreamTask(createStreamTask()));
  const stopped = stop(running);
  expect(stopped.task.state.status).toBe(status);
  expect(stopped.text).toBe(running.text);
  expect(stopped.text).not.toBe("");
  expect(advanceStreamTask(stopped)).toEqual(stopped);
  expect(cancelStreamTask(stopped)).toEqual(stopped);
  expect(stop(stopped)).toEqual(stopped);
});
it("ignores late progress after cancellation and starts with a new identity", () => {
  const streamTask = cancelStreamTask(advanceStreamTask(advanceStreamTask(createStreamTask())));
  expect(streamTask.task.state.status).toBe("cancelled");
  expect(advanceStreamTask(streamTask)).toEqual(streamTask);
  expect(createStreamTask().task.attemptId).not.toBe(streamTask.task.attemptId);
});
