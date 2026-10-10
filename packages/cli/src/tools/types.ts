import type { ModelRequestError } from "../providers/model-errors.js";
import type { LlmConfigError } from "../config.js";
import type { ZodType } from "zod";
import type {
  JobRecord,
  PendingInteraction,
  ProfileRecord,
  SessionRecord,
} from "../domain/index.js";
import type { SessionService } from "../sessions/index.js";

export type ToolExecutionPolicy = "auto" | "confirm" | "interactive";
export type ToolExposure = "shell" | "slash" | "agent";
export type ToolEntryPoint = ToolExposure | "tui";

export type ToolAvailability =
  | { available: true }
  | {
      available: false;
      reason: string;
      suggestion?: string;
    };

export type ToolPresentation =
  | { kind: "provider-open"; message: string }
  | {
      kind: "message";
      message: string;
    }
  | {
      kind: "session-list";
      message: string;
      sessions: SessionRecord[];
    }
  | {
      kind: "session-opened";
      message: string;
      session: SessionRecord;
    }
  | {
      kind: "session-deleted";
      message: string;
      sessionId: string;
    }
  | {
      kind: "profile-created";
      message: string;
      profile: ProfileRecord;
      session: SessionRecord;
      markdownPath: string;
    }
  | {
      kind: "profile-refreshed";
      message: string;
      profile: ProfileRecord;
      markdown: string;
      markdownPath: string;
    }
  | {
      kind: "job-created";
      message: string;
      job: JobRecord;
      session: SessionRecord;
      summary: string;
      jdPath: string;
    }
  | {
      kind: "resume-created";
      message: string;
      markdownPath: string;
      markdown: string;
      title: string;
    }
  | {
      kind: "content-exported";
      message: string;
      markdownPath: string;
      contentCount: number;
    };

export interface ToolContext {
  entryPoint: ToolEntryPoint;
  sessionId: string;
  sessionSnapshot: SessionRecord[];
  sessions: SessionService;
  interactionResolved?: boolean;
  signal?: AbortSignal;
}

export interface ToolInteractionDefinition<Input> {
  isRequired?(context: ToolContext, input: Input): boolean;
  create(
    context: ToolContext,
    input: Input,
    toolCallId: string,
  ): PendingInteraction | Promise<PendingInteraction>;
  resolve(input: Input, value: unknown, interaction: PendingInteraction): unknown;
}

export interface ToolConfirmation {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
}

export interface ToolDefinition<Input, Output> {
  id: string;
  title: string;
  description: string;
  inputSchema: ZodType<Input>;
  expose: {
    shell: boolean;
    slash: boolean;
    agent: boolean;
  };
  executionPolicy?: ToolExecutionPolicy;
  confirmation?(context: ToolContext, input: Input): ToolConfirmation;
  interaction?: ToolInteractionDefinition<Input>;
  checkAvailability(
    context: ToolContext,
    input: Input,
  ): ToolAvailability | Promise<ToolAvailability>;
  execute(context: ToolContext, input: Input): Promise<Output>;
  present(result: Output): ToolPresentation;
}

export interface ExecuteToolRequest {
  toolId: string;
  toolCallId: string;
  entryPoint: ToolEntryPoint;
  sessionId: string;
  input: unknown;
  approved?: boolean;
  signal?: AbortSignal;
}

export type ToolExecutionResult =
  | {
      status: "completed";
      toolCallId: string;
      output: unknown;
      presentation: ToolPresentation;
      reused: boolean;
    }
  | {
      status: "interaction-required";
      toolCallId: string;
      interaction: PendingInteraction;
      reused: boolean;
    }
  | {
      status: "unavailable";
      toolCallId: string;
      reason: string;
      suggestion?: string;
      reused: boolean;
    }
  | {
      status: "failed" | "rejected" | "cancelled";
      error?: ModelRequestError | LlmConfigError;
      toolCallId: string;
      message: string;
      reused: boolean;
    };

export interface ResolveToolInteractionRequest {
  sessionId: string;
  interactionId: string;
  value: unknown;
  signal?: AbortSignal;
}
