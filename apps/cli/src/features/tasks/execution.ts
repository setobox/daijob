import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  InputSnapshotSchema,
  IdSchema,
  type InputSnapshot,
  type Workspace,
} from "../../domain/revisions.ts";
import { ConfirmedFactSchema } from "../profile/contracts.ts";
import { MessageContentSchema } from "../sources/assets.ts";
import { ExtractionIntentSchema } from "../sources/extraction.ts";
import { ProviderConfigSchema, contextFacts } from "../providers/settings.ts";
import {
  ProviderFailure,
  type ProviderRequest,
  type ProviderStream,
} from "../providers/compatible.ts";
import { ProviderResultSchema, type ProviderResult } from "../providers/result.ts";
import { TaskSchema, type TaskEvent } from "./contracts.ts";
import { cancelTask, receiveTaskEvent, retryTask } from "./lifecycle.ts";

export const RequestMessageSchema = z.strictObject({
  id: IdSchema,
  role: z.enum(["user", "assistant", "system"]),
  text: z.string(),
  inputs: InputSnapshotSchema,
  discussionId: IdSchema.nullable(),
  content: MessageContentSchema,
});
export const ExecutionMetadataSchema = z.strictObject({
  request: z.strictObject({
    config: ProviderConfigSchema,
    messages: z.array(RequestMessageSchema),
    facts: z.array(ConfirmedFactSchema),
    purpose: z.enum([
      "message",
      "extraction",
      "profile-plan",
      "job-requirements",
      "job-suggestions",
    ]),
    instruction: z.string().optional(),
  }),
  startedAt: z.int().nonnegative(),
  elapsedMs: z.int().nonnegative(),
  phase: z.enum([
    "connecting",
    "receiving",
    "validating",
    "completed",
    "failed",
    "cancelled",
    "timeout",
    "expired",
    "interrupted",
  ]),
  output: z.string(),
  result: ProviderResultSchema.optional(),
  extractionIntent: ExtractionIntentSchema.optional(),
  reviewContext: z
    .strictObject({
      id: IdSchema,
      revision: z.int().positive(),
      target: z.enum(["profile", "resume"]),
    })
    .optional(),
  requirementsContext: z.strictObject({ id: IdSchema, revision: z.int().positive() }).optional(),
  suggestionsContext: z.strictObject({ id: IdSchema, revision: z.int().positive() }).optional(),
  followupContext: z.strictObject({ id: IdSchema, revision: z.int().positive() }).optional(),
  reviewTarget: z.enum(["profile", "resume"]).optional(),
});
export type ExecutionMetadata = z.infer<typeof ExecutionMetadataSchema>;
export type Execution = {
  task: z.infer<typeof TaskSchema>;
  text: string;
  execution: ExecutionMetadata;
};
type WithoutIdentity<T> = T extends TaskEvent
  ? Omit<T, "taskId" | "attemptId" | "sequence">
  : never;

export function createExecution(
  request: ProviderRequest,
  owner: { sessionId: string; workspace: Workspace },
  inputs: InputSnapshot,
): Execution {
  const snapshot = structuredClone({
    ...request,
    facts: contextFacts(request.config, request.facts).map((ref) =>
      request.facts.find((fact) => fact.id === ref.id)!,
    ),
  });
  const config = snapshot.config;
  return {
    text: "",
    task: TaskSchema.parse({
      id: randomUUID(),
      revision: 1,
      kind: "task",
      purpose:
        request.purpose === "message"
          ? "conversation"
          : request.purpose === "job-requirements" || request.purpose === "job-suggestions"
            ? request.purpose
            : "profile-proposal",
      owner,
      inputs,
      provider: {
        config: { id: config.id, revision: config.revision },
        type: config.type,
        model: config.model,
        capabilities: config.capabilities,
      },
      attemptId: randomUUID(),
      previousAttemptIds: [],
      lastSequence: 0,
      state: { status: "queued" },
    }),
    execution: ExecutionMetadataSchema.parse({
      request: snapshot,
      startedAt: Date.now(),
      elapsedMs: 0,
      phase: "connecting",
      output: "",
    }),
  };
}
export function retryExecution(previous: Execution): Execution {
  return {
    ...previous,
    task: retryTask(previous.task, {
      attemptId: randomUUID(),
      inputs: previous.task.inputs,
      provider: previous.task.provider,
    }),
    text: "",
    execution: {
      ...previous.execution,
      result: undefined,
      startedAt: Date.now(),
      elapsedMs: 0,
      phase: "connecting",
      output: "",
    },
  };
}
/** Extract only the JSON string preview. Incomplete JSON never becomes a business result. */
export function outputPreview(json: string): string {
  const match = /"text"\s*:\s*"/.exec(json);
  if (!match) return "";
  const rest = json.slice(match.index + match[0].length);
  let end = 0;
  while (end < rest.length) {
    if (rest[end] === '"') break;
    if (rest[end] === "\\") {
      if (end + 1 >= rest.length) break;
      if (rest[end + 1] === "u") {
        if (end + 6 > rest.length) break;
        end += 6;
      } else end += 2;
    } else end++;
  }
  try {
    return JSON.parse(`"${rest.slice(0, end)}"`) as string;
  } catch {
    return "";
  }
}
/** One runner per session. All observable updates pass identity and revision checks. */
export class TaskRunner {
  private active:
    | { value: Execution; controller: AbortController; stopTimers: () => void }
    | undefined;
  constructor(
    private readonly stream: ProviderStream,
    private readonly publish: (value: Execution) => void,
    private readonly currentInputs: (inputs: InputSnapshot) => InputSnapshot,
    private readonly onResult: (result: ProviderResult, value: Execution) => void = () => {},
    private readonly timeoutMs = 120000,
  ) {}
  start(value: Execution): void {
    if (this.active) throw new Error("本会话已有执行；请先停止或等待完成");
    if (value.task.state.status !== "queued") throw new Error("执行需要新的排队身份");
    const active = {
      value: structuredClone(value),
      controller: new AbortController(),
      stopTimers: () => {},
    };
    this.active = active;
    const accept = (event: WithoutIdentity<TaskEvent>) => {
      const task = active.value.task;
      const decision = receiveTaskEvent(
        task,
        {
          ...event,
          taskId: task.id,
          attemptId: task.attemptId,
          sequence: task.lastSequence + 1,
        } as TaskEvent,
        this.currentInputs(task.inputs),
      );
      active.value = {
        ...active.value,
        task: decision.task,
        execution: {
          ...active.value.execution,
          elapsedMs: Math.max(0, Date.now() - active.value.execution.startedAt),
        },
      };
      if (decision.task.state.status === "expired") {
        active.value.execution.phase = "expired";
        active.controller.abort();
      }
      return decision.accepted;
    };
    accept({ type: "started" });
    this.publish(structuredClone(active.value));
    const timer = setTimeout(() => {
      if (this.active !== active) return;
      accept({ type: "failed", code: "timeout" });
      active.value.execution.phase = "timeout";
      active.stopTimers();
      active.controller.abort();
      this.active = undefined;
      this.publish(structuredClone(active.value));
    }, this.timeoutMs);
    const clock = setInterval(() => {
      if (this.active !== active) return;
      active.value.execution.elapsedMs = Math.max(0, Date.now() - active.value.execution.startedAt);
      this.publish(structuredClone(active.value));
    }, 1000);
    active.stopTimers = () => {
      clearTimeout(timer);
      clearInterval(clock);
    };
    void (async () => {
      try {
        if (active.controller.signal.aborted) return;
        for await (const event of this.stream(
          active.value.execution.request,
          active.controller.signal,
        )) {
          if (active.controller.signal.aborted || this.active !== active) break;
          if (event.type === "delta") {
            if (accept({ type: "progress", text: event.text })) {
              active.value = {
                ...active.value,
                execution: {
                  ...active.value.execution,
                  phase: "receiving",
                  output: active.value.execution.output + event.text,
                },
              };
              active.value.text = outputPreview(active.value.execution.output);
            }
            this.publish(structuredClone(active.value));
          } else {
            if (!accept({ type: "progress", text: "" })) {
              this.publish(structuredClone(active.value));
              break;
            }
            active.value.execution.phase = "validating";
            this.publish(structuredClone(active.value));
            const result = ProviderResultSchema.parse(event.result);
            if (result.kind !== value.execution.request.purpose)
              throw new ProviderFailure("invalid-result");
            this.onResult(result, active.value);
            accept({
              type: "succeeded",
              result: {
                id: `${value.task.id}/${value.task.attemptId}/result`,
                revision: 1,
                kind:
                  value.task.purpose === "conversation"
                    ? "message"
                    : value.task.purpose === "job-requirements"
                      ? "job-requirements-review"
                      : value.task.purpose === "job-suggestions"
                        ? "job-suggestions-review"
                        : "profile-change-proposal",
              },
            });
            active.value = {
              ...active.value,
              text: result.text,
              execution: { ...active.value.execution, phase: "completed", result },
            };
            this.active = undefined;
            active.stopTimers();
            active.controller.abort();
            this.publish(structuredClone(active.value));
            break;
          }
        }
        if (
          this.active === active &&
          !active.controller.signal.aborted &&
          active.value.task.state.status === "running"
        )
          throw new ProviderFailure("invalid-result");
      } catch (error) {
        if (!active.controller.signal.aborted && this.active === active) {
          accept({
            type: "failed",
            code: error instanceof ProviderFailure ? error.code : "invalid-result",
          });
          active.value.execution.phase = "failed";
          this.publish(structuredClone(active.value));
        }
      } finally {
        active.stopTimers();
        if (this.active === active) this.active = undefined;
      }
    })();
  }
  stop(): void {
    const active = this.active;
    if (!active) return;
    active.value = {
      ...active.value,
      task: cancelTask(active.value.task),
      execution: {
        ...active.value.execution,
        elapsedMs: Math.max(0, Date.now() - active.value.execution.startedAt),
        phase: "cancelled",
      },
    };
    active.controller.abort();
    active.stopTimers();
    this.active = undefined;
    this.publish(structuredClone(active.value));
  }
}
