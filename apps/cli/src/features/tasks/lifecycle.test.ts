import { describe, expect, it } from "vite-plus/test";
import { jobInputs, makeTask, provider } from "../../testing/fixtures.ts";
import { TaskSchema, type Task, type TaskEvent } from "./contracts.ts";
import { cancelTask, expireTask, receiveTaskEvent, restoreTask, retryTask } from "./lifecycle.ts";

const result = { kind: "profile-change-proposal", id: "proposal-1", revision: 1 } as const;
const event = (type: "started" | "progress" | "succeeded" | "failed", sequence = 1): TaskEvent => {
  const identity = { taskId: "task-1", attemptId: "attempt-1", sequence };
  switch (type) {
    case "started":
      return { ...identity, type };
    case "progress":
      return { ...identity, type, text: "部分输出" };
    case "succeeded":
      return { ...identity, type, result };
    case "failed":
      return { ...identity, type, code: "timeout" };
  }
};
const running = (): Task => receiveTaskEvent(makeTask(), event("started"), jobInputs).task;
const succeed = (task: Task): Task => receiveTaskEvent(task, event("succeeded", 3), jobInputs).task;

describe("task execution lifecycle", () => {
  it("preserves identity and ownership when a retry argument includes unrelated fields", () => {
    const original = cancelTask(makeTask());
    const widerArgument = {
      ...makeTask(),
      id: "foreign-task",
      purpose: "conversation" as const,
      owner: { sessionId: "foreign-session", workspace: { kind: "job" as const, jobId: "job-a" } },
      attemptId: "attempt-2",
    };
    const retried = retryTask(original, widerArgument);
    expect(retried.id).toBe(original.id);
    expect(retried.owner).toEqual(original.owner);
    expect(retried.purpose).toBe(original.purpose);
  });
  it("accepts ordered events once and only publishes a complete result", () => {
    const queued = makeTask();
    const started = receiveTaskEvent(queued, event("started"), jobInputs);
    expect(started.accepted).toBe(true);
    const streamed = receiveTaskEvent(started.task, event("progress", 2), jobInputs);
    expect(streamed.accepted).toBe(true);
    expect(streamed.task.state).toEqual({ status: "running" });
    const completed = receiveTaskEvent(streamed.task, event("succeeded", 3), jobInputs);
    expect(completed).toMatchObject({
      accepted: true,
      task: { state: { status: "succeeded", result }, revision: 4 },
    });
    expect(receiveTaskEvent(completed.task, event("succeeded", 4), jobInputs)).toEqual({
      task: completed.task,
      accepted: false,
    });
    expect(queued.state.status).toBe("queued");
    expect(queued.revision).toBe(1);
  });
  it("ignores duplicate/out-of-order events, foreign identities and results before start", () => {
    const task = running();
    for (const incoming of [
      event("progress", 1),
      event("started", 2),
      { ...event("progress", 2), attemptId: "old" },
      { ...event("succeeded", 2), taskId: "other" },
    ]) {
      const decision = receiveTaskEvent(task, incoming, jobInputs);
      expect(decision.accepted).toBe(false);
      expect(decision.task).toBe(task);
    }
    expect(receiveTaskEvent(makeTask(), event("succeeded"), jobInputs).accepted).toBe(false);
  });
  it.each(["queued", "running"] as const)(
    "cancels %s immediately and rejects all late events",
    (status) => {
      const cancelled = cancelTask(status === "queued" ? makeTask() : running());
      expect(cancelled.state.status).toBe("cancelled");
      for (const type of ["started", "progress", "failed", "succeeded"] as const) {
        expect(receiveTaskEvent(cancelled, event(type, 9), jobInputs)).toEqual({
          task: cancelled,
          accepted: false,
        });
      }
      expect(cancelTask(cancelled)).toBe(cancelled);
    },
  );
  it("preserves success if completion wins the race with cancellation", () => {
    const completed = succeed(running());
    expect(cancelTask(completed)).toBe(completed);
  });
  it.each(["queued", "running"] as const)(
    "restores old %s executions as interrupted without retry",
    (status) => {
      const task = status === "queued" ? makeTask() : running();
      const restored = restoreTask(task);
      expect(restored.state.status).toBe("interrupted");
      expect(restored.attemptId).toBe(task.attemptId);
      expect(restoreTask(restored)).toBe(restored);
      expect(receiveTaskEvent(restored, event("succeeded", 9), jobInputs).accepted).toBe(false);
    },
  );
  it("preserves failure and rejects a late success", () => {
    const failed = receiveTaskEvent(makeTask(), event("failed"), jobInputs).task;
    expect(failed.state).toEqual({ status: "failed", code: "timeout" });
    expect(receiveTaskEvent(failed, event("succeeded", 9), jobInputs)).toEqual({
      task: failed,
      accepted: false,
    });
    expect(restoreTask(failed)).toBe(failed);
  });
  it("rejects a result of the wrong kind as invalid-result", () => {
    const decision = receiveTaskEvent(
      running(),
      {
        ...event("succeeded", 2),
        type: "succeeded",
        result: { kind: "message", id: "m", revision: 1 },
      },
      jobInputs,
    );
    expect(decision.accepted).toBe(false);
    expect(decision.task.state).toEqual({ status: "failed", code: "invalid-result" });
    expect(
      TaskSchema.safeParse({
        ...makeTask(),
        state: { status: "succeeded", result: { kind: "message", id: "m", revision: 1 } },
      }).success,
    ).toBe(false);
  });
  it.each(["source", "profile", "job"] as const)(
    "expires changed %s inputs before accepting stream text or success",
    (kind) => {
      const changed = jobInputs.map((input) =>
        input.kind === kind ? { ...input, revision: 2 } : input,
      );
      for (const type of ["progress", "succeeded"] as const) {
        const decision = receiveTaskEvent(running(), event(type, 2), changed);
        expect(decision.accepted).toBe(false);
        expect(decision.task.state).toEqual({ status: "expired" });
        expect(receiveTaskEvent(decision.task, event("succeeded", 3), jobInputs).accepted).toBe(
          false,
        );
      }
    },
  );
  it("retains historical success when invalidated, without keeping it effective", () => {
    const expired = expireTask(succeed(running()));
    expect(expired.state).toEqual({ status: "expired", previousResult: result });
    expect(expireTask(expired)).toBe(expired);
  });
  it("keeps the result owner/config snapshot even when the UI switches workspace/config", () => {
    const task = running();
    const other = makeTask({
      id: "task-b",
      owner: { sessionId: "session-b", workspace: { kind: "general" } },
      inputs: [],
      provider: { ...provider, config: { id: "new", revision: 1 } },
    });
    expect(receiveTaskEvent(other, event("succeeded", 2), other.inputs).accepted).toBe(false);
    const completed = succeed(task);
    expect(completed.owner).toEqual(task.owner);
    expect(completed.provider).toEqual(provider);
    expect(other.state.status).toBe("queued");
  });
  it.each(["failed", "cancelled", "interrupted", "expired"] as const)(
    "explicitly retries %s with a new execution identity",
    (status) => {
      const state = status === "failed" ? { status, code: "timeout" as const } : { status };
      const old = makeTask({ state });
      const changed = jobInputs.map((input) => ({ ...input, revision: 2 }));
      const next = retryTask(old, { attemptId: "attempt-2", inputs: changed, provider });
      expect(next).toMatchObject({
        id: old.id,
        revision: 2,
        attemptId: "attempt-2",
        previousAttemptIds: ["attempt-1"],
        state: { status: "queued" },
        lastSequence: 0,
        inputs: changed,
      });
      expect(receiveTaskEvent(next, event("succeeded", 99), changed)).toEqual({
        task: next,
        accepted: false,
      });
      expect(
        receiveTaskEvent(next, { ...event("started"), attemptId: next.attemptId }, changed)
          .accepted,
      ).toBe(true);
      expect(old.attemptId).toBe("attempt-1");
    },
  );
  it("never reuses any previous attempt ID or retries a successful/active task", () => {
    const cancelled = cancelTask(makeTask());
    expect(() =>
      retryTask(cancelled, { attemptId: cancelled.attemptId, inputs: jobInputs, provider }),
    ).toThrow();
    const second = cancelTask(
      retryTask(cancelled, { attemptId: "attempt-2", inputs: jobInputs, provider }),
    );
    expect(() =>
      retryTask(second, { attemptId: "attempt-1", inputs: jobInputs, provider }),
    ).toThrow();
    for (const task of [makeTask(), running(), succeed(running())]) {
      expect(() =>
        retryTask(task, { attemptId: "attempt-new", inputs: jobInputs, provider }),
      ).toThrow();
    }
  });
});
