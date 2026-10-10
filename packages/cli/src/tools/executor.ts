import { ModelRequestError } from "../providers/model-errors.js";
import { LlmConfigError } from "../config.js";
import { randomUUID } from "node:crypto";
import { z, type ZodError } from "zod";
import type {
  FormInteraction,
  PendingInteraction,
  SessionRecord,
  ToolInvocationRecord,
} from "../domain/index.js";
import { jobRecordSchema, profileRecordSchema, sessionRecordSchema } from "../domain/index.js";
import type { SessionService } from "../sessions/index.js";
import { ToolRegistry } from "./registry.js";
import type {
  ExecuteToolRequest,
  ResolveToolInteractionRequest,
  ToolAvailability,
  ToolContext,
  ToolDefinition,
  ToolExecutionResult,
  ToolPresentation,
} from "./types.js";

const persistedResultSchema = z.strictObject({
  output: z.unknown(),
  presentation: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("provider-open"), message: z.string() }),
    z.strictObject({ kind: z.literal("message"), message: z.string() }),
    z.strictObject({
      kind: z.literal("session-list"),
      message: z.string(),
      sessions: z.array(sessionRecordSchema),
    }),
    z.strictObject({
      kind: z.literal("session-opened"),
      message: z.string(),
      session: sessionRecordSchema,
    }),
    z.strictObject({
      kind: z.literal("session-deleted"),
      message: z.string(),
      sessionId: z.string(),
    }),
    z.strictObject({
      kind: z.literal("profile-created"),
      message: z.string(),
      profile: profileRecordSchema,
      session: sessionRecordSchema,
      markdownPath: z.string(),
    }),
    z.strictObject({
      kind: z.literal("profile-refreshed"),
      message: z.string(),
      profile: profileRecordSchema,
      markdown: z.string(),
      markdownPath: z.string(),
    }),
    z.strictObject({
      kind: z.literal("job-created"),
      message: z.string(),
      job: jobRecordSchema,
      session: sessionRecordSchema,
      summary: z.string(),
      jdPath: z.string(),
    }),
    z.strictObject({
      kind: z.literal("resume-created"),
      message: z.string(),
      markdownPath: z.string(),
      markdown: z.string(),
      title: z.string(),
    }),
    z.strictObject({
      kind: z.literal("content-exported"),
      message: z.string(),
      markdownPath: z.string(),
      contentCount: z.number().int().positive(),
    }),
  ]) satisfies z.ZodType<ToolPresentation>,
});

export interface ToolExecutorOptions {
  now?: () => Date;
  createId?: () => string;
}

interface RunValidatedInput {
  context: ToolContext;
  definition: ToolDefinition<unknown, unknown>;
  invocation: ToolInvocationRecord;
  input: unknown;
  owner: SessionRecord;
}

function getErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return typeof error === "object" && error !== null && "suggestion" in error
    ? `${message}\n${String((error as { suggestion?: unknown }).suggestion)}`
    : message;
}

function setInvocation(
  session: SessionRecord,
  invocation: ToolInvocationRecord,
  pendingInteraction?: PendingInteraction,
): SessionRecord {
  const invocationIndex = session.toolInvocations.findIndex(
    (candidate) => candidate.toolCallId === invocation.toolCallId,
  );
  const toolInvocations = [...session.toolInvocations];

  if (invocationIndex === -1) {
    toolInvocations.push(invocation);
  } else {
    toolInvocations[invocationIndex] = invocation;
  }

  const { pendingInteraction: _pendingInteraction, ...sessionWithoutInteraction } = session;
  return {
    ...sessionWithoutInteraction,
    updatedAt: invocation.updatedAt,
    toolInvocations,
    ...(pendingInteraction === undefined ? {} : { pendingInteraction }),
  };
}

function createValidationInteraction(
  toolCallId: string,
  error: ZodError,
  createdAt: string,
  createId: () => string,
): FormInteraction {
  const fieldPaths = new Set(
    error.issues.map((issue) => issue.path.map(String).join(".") || "input"),
  );
  return {
    id: createId(),
    toolCallId,
    kind: "form",
    title: "补充任务信息",
    message: "缺少或无法识别必要参数，请补充后继续。",
    createdAt,
    fields: [...fieldPaths].map((fieldPath) => ({
      id: fieldPath.replaceAll(/[^a-z0-9._-]/giu, "-") || "input",
      label:
        (
          {
            resumePath: "简历文件路径",
            jd: "职位描述或本地文件路径",
            sessionId: "目标记录",
            profileId: "个人资料",
            instructions: "修改要求",
            fileName: "文件名",
          } as Record<string, string>
        )[fieldPath] ?? fieldPath,
      type: "text" as const,
      required: true,
    })),
  };
}

function mergeFormValue(input: unknown, value: unknown): unknown {
  if (
    typeof input === "object" &&
    input !== null &&
    !Array.isArray(input) &&
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  ) {
    return { ...input, ...value };
  }

  return value;
}

function terminalResult(invocation: ToolInvocationRecord, reused = true): ToolExecutionResult {
  if (invocation.status === "completed") {
    const persisted = persistedResultSchema.safeParse(invocation.output);
    if (persisted.success) {
      return {
        status: "completed",
        toolCallId: invocation.toolCallId,
        output: persisted.data.output,
        presentation: persisted.data.presentation,
        reused,
      };
    }

    return {
      status: "failed",
      toolCallId: invocation.toolCallId,
      message: "已保存的工具结果无法读取。",
      reused,
    };
  }

  return {
    status:
      invocation.status === "rejected"
        ? "rejected"
        : invocation.status === "cancelled"
          ? "cancelled"
          : "failed",
    toolCallId: invocation.toolCallId,
    message: invocation.error ?? "工具调用未完成。",
    reused,
  };
}

export class ToolExecutor {
  readonly #registry: ToolRegistry;
  readonly #sessions: SessionService;
  readonly #now: () => Date;
  readonly #createId: () => string;

  constructor(registry: ToolRegistry, sessions: SessionService, options: ToolExecutorOptions = {}) {
    this.#registry = registry;
    this.#sessions = sessions;
    this.#now = options.now ?? (() => new Date());
    this.#createId = options.createId ?? randomUUID;
  }

  async #context(
    entryPoint: ToolContext["entryPoint"],
    sessionId: string,
    signal?: AbortSignal,
    interactionResolved?: boolean,
  ) {
    return {
      entryPoint,
      sessionId,
      sessionSnapshot: await this.#sessions.list(),
      sessions: this.#sessions,
      ...(interactionResolved === undefined ? {} : { interactionResolved }),
      ...(signal === undefined ? {} : { signal }),
    } satisfies ToolContext;
  }

  async #save(
    owner: SessionRecord,
    invocation: ToolInvocationRecord,
    pendingInteraction?: PendingInteraction,
  ): Promise<SessionRecord> {
    const session = setInvocation(
      owner,
      invocation,
      pendingInteraction ??
        (invocation.toolId === "provider.manage" ? owner.pendingInteraction : undefined),
    );
    await this.#sessions.save(session);
    return session;
  }

  async #unavailable(
    owner: SessionRecord,
    invocation: ToolInvocationRecord,
    availability: Extract<ToolAvailability, { available: false }>,
  ): Promise<ToolExecutionResult> {
    const updatedAt = this.#now().toISOString();
    await this.#save(owner, {
      ...invocation,
      status: "failed",
      error: availability.reason,
      updatedAt,
    });
    return {
      status: "unavailable",
      toolCallId: invocation.toolCallId,
      reason: availability.reason,
      ...(availability.suggestion === undefined ? {} : { suggestion: availability.suggestion }),
      reused: false,
    };
  }

  async #runValidated({
    context,
    definition,
    invocation,
    input,
    owner,
  }: RunValidatedInput): Promise<ToolExecutionResult> {
    const availability = await definition.checkAvailability(context, input);
    if (!availability.available) {
      return this.#unavailable(owner, invocation, availability);
    }

    const runningAt = this.#now().toISOString();
    const runningInvocation: ToolInvocationRecord = {
      ...invocation,
      input,
      status: "running",
      updatedAt: runningAt,
    };
    owner = await this.#save(owner, runningInvocation);

    try {
      const output = await definition.execute(context, input);
      const presentation = definition.present(output);
      const completedAt = this.#now().toISOString();
      const completedInvocation: ToolInvocationRecord = {
        ...runningInvocation,
        status: "completed",
        output: { output, presentation },
        updatedAt: completedAt,
      };

      try {
        if (presentation.kind !== "session-deleted" || presentation.sessionId !== owner.id) {
          const latestOwner = await this.#sessions.get(owner.id);
          await this.#save(latestOwner, completedInvocation);
        }
      } catch (error) {
        throw new Error(`工具结果无法持久化：${getErrorMessage(error)}`, { cause: error });
      }

      return {
        status: "completed",
        toolCallId: invocation.toolCallId,
        output,
        presentation,
        reused: false,
      };
    } catch (error) {
      const message = getErrorMessage(error);
      const status = context.signal?.aborted ? "cancelled" : "failed";
      const failedInvocation: ToolInvocationRecord = {
        ...runningInvocation,
        status,
        error: message,
        updatedAt: this.#now().toISOString(),
      };
      try {
        const latestOwner = await this.#sessions.get(owner.id);
        await this.#save(latestOwner, failedInvocation);
      } catch {
        // Preserve the original tool failure when its owner is no longer available.
      }
      return {
        status,
        ...(error instanceof ModelRequestError || error instanceof LlmConfigError ? { error } : {}),
        toolCallId: invocation.toolCallId,
        message,
        reused: false,
      };
    }
  }

  async execute(request: ExecuteToolRequest): Promise<ToolExecutionResult> {
    const definition = this.#registry.getForEntryPoint(request.toolId, request.entryPoint);
    if (!definition) {
      return {
        status: "unavailable",
        toolCallId: request.toolCallId,
        reason: `当前入口不能使用工具：${request.toolId}`,
        suggestion: "请执行 /help 查看当前可用命令。",
        reused: false,
      };
    }

    // Local read-only commands do not need an owner or a persisted invocation.
    if (["help", "session.list", "provider.manage"].includes(request.toolId)) {
      const parsed = definition.inputSchema.safeParse(request.input);
      if (!parsed.success)
        return {
          status: "unavailable",
          toolCallId: request.toolCallId,
          reason: "无法识别参数。",
          reused: false,
        };
      const output = await definition.execute(
        await this.#context(request.entryPoint, request.sessionId, request.signal),
        parsed.data,
      );
      return {
        status: "completed",
        toolCallId: request.toolCallId,
        output,
        presentation: definition.present(output),
        reused: false,
      };
    }
    let owner = await this.#sessions.get(request.sessionId);
    const existing = owner.toolInvocations.find(
      (invocation) => invocation.toolCallId === request.toolCallId,
    );

    if (existing && existing.toolId !== request.toolId) {
      return {
        status: "failed",
        toolCallId: request.toolCallId,
        message: "toolCallId 已被另一个工具使用。",
        reused: true,
      };
    }

    if (existing?.status === "awaiting-interaction") {
      if (request.approved === true && owner.pendingInteraction?.kind === "confirm") {
        return this.resolveInteraction({
          sessionId: request.sessionId,
          interactionId: owner.pendingInteraction.id,
          value: true,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
      }

      if (
        owner.pendingInteraction?.kind === "form" &&
        ((!definition.inputSchema.safeParse(existing.input).success &&
          definition.inputSchema.safeParse(request.input).success) ||
          (definition.interaction !== undefined && request.approved === true))
      ) {
        return this.resolveInteraction({
          sessionId: request.sessionId,
          interactionId: owner.pendingInteraction.id,
          value: request.input,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
      }

      if (
        definition.interaction !== undefined &&
        request.approved === true &&
        owner.pendingInteraction &&
        owner.pendingInteraction.kind !== "confirm"
      ) {
        return this.resolveInteraction({
          sessionId: request.sessionId,
          interactionId: owner.pendingInteraction.id,
          value: request.input,
          ...(request.signal === undefined ? {} : { signal: request.signal }),
        });
      }

      if (owner.pendingInteraction?.toolCallId === request.toolCallId) {
        return {
          status: "interaction-required",
          toolCallId: request.toolCallId,
          interaction: owner.pendingInteraction,
          reused: true,
        };
      }
    }

    if (existing) {
      if (["completed", "failed", "rejected", "cancelled"].includes(existing.status)) {
        return terminalResult(existing);
      }

      const cancelledInvocation: ToolInvocationRecord = {
        ...existing,
        status: "cancelled",
        error: "上次工具调用在完成前中断，为避免重复副作用，本次未重新执行。",
        updatedAt: this.#now().toISOString(),
      };
      await this.#save(owner, cancelledInvocation);
      return terminalResult(cancelledInvocation);
    }

    if (owner.pendingInteraction && request.toolId !== "provider.manage") {
      return {
        status: "unavailable",
        toolCallId: request.toolCallId,
        reason: "当前会话已有待处理交互。",
        suggestion: "请先完成或取消当前确认。",
        reused: false,
      };
    }

    const createdAt = this.#now().toISOString();
    let invocation: ToolInvocationRecord = {
      toolCallId: request.toolCallId,
      toolId: request.toolId,
      status: "pending",
      input: request.input,
      createdAt,
      updatedAt: createdAt,
    };
    owner = await this.#save(owner, invocation);
    const parsedInput = definition.inputSchema.safeParse(request.input);

    if (!parsedInput.success) {
      const interaction = createValidationInteraction(
        request.toolCallId,
        parsedInput.error,
        createdAt,
        this.#createId,
      );
      invocation = { ...invocation, status: "awaiting-interaction" };
      await this.#save(owner, invocation, interaction);
      return {
        status: "interaction-required",
        toolCallId: request.toolCallId,
        interaction,
        reused: false,
      };
    }

    const context = await this.#context(request.entryPoint, request.sessionId, request.signal);
    const availability = await definition.checkAvailability(context, parsedInput.data);
    if (!availability.available) {
      return this.#unavailable(owner, invocation, availability);
    }

    if (definition.executionPolicy === "confirm" && request.approved !== true) {
      const confirmation = definition.confirmation?.(context, parsedInput.data);
      const interaction: PendingInteraction = {
        id: this.#createId(),
        toolCallId: request.toolCallId,
        kind: "confirm",
        title: confirmation?.title ?? definition.title,
        message: confirmation?.message ?? `确认执行“${definition.title}”吗？`,
        createdAt,
        confirmLabel: confirmation?.confirmLabel ?? "确认",
        cancelLabel: confirmation?.cancelLabel ?? "取消",
      };
      invocation = { ...invocation, input: parsedInput.data, status: "awaiting-interaction" };
      await this.#save(owner, invocation, interaction);
      return {
        status: "interaction-required",
        toolCallId: request.toolCallId,
        interaction,
        reused: false,
      };
    }

    if (definition.executionPolicy === "interactive") {
      if (!definition.interaction) {
        return this.#unavailable(owner, invocation, {
          available: false,
          reason: `工具 ${definition.id} 未配置交互请求。`,
        });
      }

      if (definition.interaction.isRequired?.(context, parsedInput.data) === false) {
        return this.#runValidated({
          context,
          definition,
          invocation: { ...invocation, input: parsedInput.data },
          input: parsedInput.data,
          owner,
        });
      }

      let interaction: PendingInteraction;
      try {
        interaction = await definition.interaction.create(
          context,
          parsedInput.data,
          request.toolCallId,
        );
      } catch (error) {
        const status = request.signal?.aborted ? "cancelled" : "failed";
        const message = getErrorMessage(error);
        await this.#save(owner, {
          ...invocation,
          input: parsedInput.data,
          status,
          error: message,
          updatedAt: this.#now().toISOString(),
        });
        return {
          status,
          toolCallId: request.toolCallId,
          message,
          reused: false,
        };
      }
      invocation = { ...invocation, input: parsedInput.data, status: "awaiting-interaction" };
      await this.#save(owner, invocation, interaction);
      return {
        status: "interaction-required",
        toolCallId: request.toolCallId,
        interaction,
        reused: false,
      };
    }

    return this.#runValidated({
      context,
      definition,
      invocation: { ...invocation, input: parsedInput.data },
      input: parsedInput.data,
      owner,
    });
  }

  async resolveInteraction(request: ResolveToolInteractionRequest): Promise<ToolExecutionResult> {
    let owner = await this.#sessions.get(request.sessionId);
    const interaction = owner.pendingInteraction;
    if (!interaction || interaction.id !== request.interactionId) {
      return {
        status: "failed",
        toolCallId: interaction?.toolCallId ?? "unknown",
        message: "待处理交互不存在或已经完成。",
        reused: false,
      };
    }

    const invocation = owner.toolInvocations.find(
      (candidate) => candidate.toolCallId === interaction.toolCallId,
    );
    if (!invocation || invocation.status !== "awaiting-interaction") {
      return {
        status: "failed",
        toolCallId: interaction.toolCallId,
        message: "工具调用状态与待处理交互不一致。",
        reused: false,
      };
    }

    if (request.value === false || request.value === undefined) {
      const status = request.value === false ? "rejected" : "cancelled";
      const terminalInvocation: ToolInvocationRecord = {
        ...invocation,
        status,
        error: status === "rejected" ? "用户拒绝执行。" : "用户取消执行。",
        updatedAt: this.#now().toISOString(),
      };
      await this.#save(owner, terminalInvocation);
      return terminalResult(terminalInvocation, false);
    }

    const definition = this.#registry.get(invocation.toolId);
    if (!definition) {
      return {
        status: "failed",
        toolCallId: invocation.toolCallId,
        message: `工具未注册：${invocation.toolId}`,
        reused: false,
      };
    }

    const originalInputIsValid = definition.inputSchema.safeParse(invocation.input).success;
    const isValidationInteraction = interaction.kind === "form" && !originalInputIsValid;
    const rawInput =
      definition.interaction && !isValidationInteraction
        ? definition.interaction.resolve(invocation.input, request.value, interaction)
        : interaction.kind === "form"
          ? mergeFormValue(invocation.input, request.value)
          : invocation.input;
    const parsedInput = definition.inputSchema.safeParse(rawInput);
    if (!parsedInput.success) {
      const nextInteraction = createValidationInteraction(
        invocation.toolCallId,
        parsedInput.error,
        this.#now().toISOString(),
        this.#createId,
      );
      const nextInvocation = {
        ...invocation,
        input: rawInput,
        updatedAt: this.#now().toISOString(),
      };
      await this.#save(owner, nextInvocation, nextInteraction);
      return {
        status: "interaction-required",
        toolCallId: invocation.toolCallId,
        interaction: nextInteraction,
        reused: false,
      };
    }

    const context = await this.#context(
      "tui",
      request.sessionId,
      request.signal,
      !isValidationInteraction,
    );
    const availability = await definition.checkAvailability(context, parsedInput.data);
    if (!availability.available) {
      return this.#unavailable(owner, invocation, availability);
    }

    if (isValidationInteraction && definition.executionPolicy === "confirm") {
      const createdAt = this.#now().toISOString();
      const confirmationDetails = definition.confirmation?.(context, parsedInput.data);
      const confirmation: PendingInteraction = {
        id: this.#createId(),
        toolCallId: invocation.toolCallId,
        kind: "confirm",
        title: confirmationDetails?.title ?? definition.title,
        message: confirmationDetails?.message ?? `确认执行“${definition.title}”吗？`,
        createdAt,
        confirmLabel: confirmationDetails?.confirmLabel ?? "确认",
        cancelLabel: confirmationDetails?.cancelLabel ?? "取消",
      };
      await this.#save(
        owner,
        {
          ...invocation,
          input: parsedInput.data,
          status: "awaiting-interaction",
          updatedAt: createdAt,
        },
        confirmation,
      );
      return {
        status: "interaction-required",
        toolCallId: invocation.toolCallId,
        interaction: confirmation,
        reused: false,
      };
    }

    const needsNextInteractiveRequest =
      definition.executionPolicy === "interactive" &&
      definition.interaction &&
      (isValidationInteraction
        ? definition.interaction.isRequired?.(context, parsedInput.data) !== false
        : definition.interaction.isRequired?.(context, parsedInput.data) === true);
    if (needsNextInteractiveRequest && definition.interaction) {
      const nextInteraction = await definition.interaction.create(
        context,
        parsedInput.data,
        invocation.toolCallId,
      );
      await this.#save(
        owner,
        {
          ...invocation,
          input: parsedInput.data,
          status: "awaiting-interaction",
          updatedAt: this.#now().toISOString(),
        },
        nextInteraction,
      );
      return {
        status: "interaction-required",
        toolCallId: invocation.toolCallId,
        interaction: nextInteraction,
        reused: false,
      };
    }

    owner = await this.#sessions.get(request.sessionId);
    return this.#runValidated({
      context,
      definition,
      invocation: { ...invocation, input: parsedInput.data, status: "pending" },
      input: parsedInput.data,
      owner,
    });
  }
}
