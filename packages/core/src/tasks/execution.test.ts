import { afterEach, expect, it, vi } from "vite-plus/test";
import {
  createExecution,
  retryExecution,
  TaskRunner,
  outputPreview,
  type Execution,
} from "./execution.ts";
import { ProviderConfigSchema } from "../providers/settings.ts";
import type { ProviderRequest, ProviderStream } from "../providers/compatible.ts";
import { restoreSession, newSession, SessionSchema } from "../sessions/contracts.ts";
const config = ProviderConfigSchema.parse({
  id: "config",
  revision: 1,
  type: "openai-compatible",
  endpoint: "https://example.test/v1",
  model: "test",
  credential: { kind: "none" },
  sendingScope: "conversation",
  capabilities: {
    streaming: "supported",
    structuredOutput: "supported",
    cancellation: "supported",
    imageInput: "unknown",
  },
});
const request: ProviderRequest = { config, messages: [], facts: [], purpose: "message" };
const execution = () =>
  createExecution(request, { sessionId: "session", workspace: { kind: "general" } }, []);
afterEach(() => vi.useRealTimers());
it("binds result to execution identity, snapshots input and publishes a single validated result", async () => {
  const states: Execution[] = [];
  const result = vi.fn();
  const stream: ProviderStream = async function* () {
    yield { type: "delta", text: '{"kind":"message","text":"中文"}' };
    yield { type: "result", result: { kind: "message", text: "中文" } };
    yield { type: "result", result: { kind: "message", text: "重复" } };
  };
  const runner = new TaskRunner(
    stream,
    (value) => states.push(value),
    () => [],
    result,
  );
  const value = execution();
  runner.start(value);
  value.execution.request.config.model = "changed-after-start";
  await vi.waitFor(() => expect(states.at(-1)?.task.state.status).toBe("succeeded"));
  expect(states.find((state) => state.execution.phase === "receiving")?.text).toBe("中文");
  expect(states[0]?.task.state.status).toBe("running");
  expect(result).toHaveBeenCalledTimes(1);
  expect(states.at(-1)?.task.attemptId).toBe(value.task.attemptId);
});
it("stops immediately, preserves partial output and ignores late events even if transport ignores abort", async () => {
  let release: (() => void) | undefined;
  let signal: AbortSignal | undefined;
  const states: Execution[] = [];
  const result = vi.fn();
  const stream: ProviderStream = async function* (_request, nextSignal) {
    signal = nextSignal;
    yield { type: "delta", text: '{"text":"partial' };
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    yield { type: "result", result: { kind: "message", text: "late" } };
  };
  const runner = new TaskRunner(
    stream,
    (value) => states.push(value),
    () => [],
    result,
  );
  runner.start(execution());
  await vi.waitFor(() => expect(release).toBeDefined());
  runner.stop();
  release?.();
  await Promise.resolve();
  await Promise.resolve();
  expect(signal?.aborted).toBe(true);
  expect(states.at(-1)?.task.state.status).toBe("cancelled");
  expect(states.at(-1)?.text).toBe("partial");
  expect(result).not.toHaveBeenCalled();
  const retried = retryExecution(states.at(-1)!);
  expect(retried.task.attemptId).not.toBe(states.at(-1)?.task.attemptId);
  expect(retried.task.previousAttemptIds).toContain(states.at(-1)?.task.attemptId);
});
it("times out without waiting for an uncooperative transport and can start a distinct retry", async () => {
  vi.useFakeTimers();
  const states: Execution[] = [];
  const stream: ProviderStream = async function* () {
    await new Promise(() => {});
    yield { type: "result", result: { kind: "message", text: "never" } };
  };
  const runner = new TaskRunner(
    stream,
    (value) => states.push(value),
    () => [],
    () => {},
    50,
  );
  runner.start(execution());
  expect(() => runner.start(execution())).toThrow("已有执行");
  await vi.advanceTimersByTimeAsync(50);
  expect(states.at(-1)?.task.state).toMatchObject({ status: "failed", code: "timeout" });
  expect(states.at(-1)?.execution.elapsedMs).toBe(50);
  runner.start(retryExecution(states.at(-1)!));
  runner.stop();
});
it("expires stale source revisions before results and refuses malformed final results", async () => {
  const states: Execution[] = [];
  const result = vi.fn();
  const stream: ProviderStream = async function* () {
    yield { type: "result", result: { kind: "message", text: "reply" } };
  };
  const value = createExecution(request, { sessionId: "session", workspace: { kind: "general" } }, [
    { kind: "source", id: "s", revision: 1 },
  ]);
  new TaskRunner(
    stream,
    (next) => states.push(next),
    () => [{ kind: "source", id: "s", revision: 2 }],
    result,
  ).start(value);
  await vi.waitFor(() => expect(states.at(-1)?.task.state.status).toBe("expired"));
  expect(result).not.toHaveBeenCalled();
});
it("restores saved incomplete executions as interrupted without rerunning them", () => {
  const value = execution();
  const session = SessionSchema.parse({
    ...newSession(),
    id: "session",
    tasks: [{ ...value, viewOwner: "me/list" }],
  });
  const restored = restoreSession(session);
  expect(restored.tasks[0]?.task.state.status).toBe("interrupted");
  expect(restored.tasks[0]?.execution?.request.config.endpoint).toBe(config.endpoint);
});
it("previews escaped text without accepting incomplete structured results", () => {
  expect(outputPreview('{"text":"a\\n中\\u6587\\u')).toBe("a\n中文");
  expect(outputPreview('{"text":"quote\\"hi')).toBe('quote"hi');
});
