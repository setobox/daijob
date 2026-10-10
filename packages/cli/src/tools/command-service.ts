import { randomUUID } from "node:crypto";
import { ToolExecutor } from "./executor.js";
import type {
  ExecuteToolRequest,
  ResolveToolInteractionRequest,
  ToolEntryPoint,
  ToolExecutionResult,
} from "./types.js";

export interface ExecuteCommandInput {
  entryPoint: Extract<ToolEntryPoint, "shell" | "slash" | "tui">;
  sessionId: string;
  toolId: string;
  input: unknown;
  toolCallId?: string;
  approved?: boolean;
  signal?: AbortSignal;
}

export interface ExecuteSlashCommandInput {
  command: string;
  sessionId: string;
  signal?: AbortSignal;
}

export interface CommandServiceOptions {
  createId?: () => string;
}

function parseSlashArguments(command: string): string[] {
  const arguments_: string[] = [];
  const matcher = /"([^"]*)"|'([^']*)'|(\S+)/gu;
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(command)) !== null) {
    arguments_.push(match[1] ?? match[2] ?? match[3] ?? "");
  }
  return arguments_;
}

function parseSlashRemainder(command: string): string {
  const firstWhitespace = command.search(/\s/u);
  if (firstWhitespace === -1) {
    return "";
  }
  const remainder = command.slice(firstWhitespace).trim();
  const quote = remainder[0];
  return (quote === '"' || quote === "'") && remainder.at(-1) === quote
    ? remainder.slice(1, -1)
    : remainder;
}

export class CommandService {
  readonly #executor: ToolExecutor;
  readonly #createId: () => string;

  constructor(executor: ToolExecutor, options: CommandServiceOptions = {}) {
    this.#executor = executor;
    this.#createId = options.createId ?? randomUUID;
  }

  execute(input: ExecuteCommandInput): Promise<ToolExecutionResult> {
    const request: ExecuteToolRequest = {
      toolId: input.toolId,
      toolCallId: input.toolCallId ?? this.#createId(),
      entryPoint: input.entryPoint,
      sessionId: input.sessionId,
      input: input.input,
      ...(input.approved === undefined ? {} : { approved: input.approved }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    };
    return this.#executor.execute(request);
  }

  executeSlash(input: ExecuteSlashCommandInput): Promise<ToolExecutionResult> {
    const [commandName = "", ...arguments_] = parseSlashArguments(input.command.trim());
    const normalizedName = commandName.toLowerCase();

    if (normalizedName === "/provider") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "provider.manage",
        input: {},
        approved: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/help") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "help",
        input: { all: arguments_[0] === "all" },
        approved: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/list") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "session.list",
        input: {},
        approved: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/agent") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "agent.start",
        input: { title: arguments_.join(" ") || undefined },
        approved: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/add") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "profile.add",
        input: { resumePath: arguments_.join(" ") },
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/refresh") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "profile.refresh",
        input: { profileId: arguments_[0] },
        approved: true,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/job") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "job.create",
        input: { jd: parseSlashRemainder(input.command), sourceMode: "auto" },
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/resume") {
      const action = arguments_[0]?.toLowerCase();
      if (action === "generate") {
        return this.execute({
          entryPoint: "slash",
          sessionId: input.sessionId,
          toolId: "resume.generate",
          input: { mode: "auto", jobId: arguments_[1] },
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
      }
      if (action === "edit") {
        return this.execute({
          entryPoint: "slash",
          sessionId: input.sessionId,
          toolId: "resume.edit",
          input: { instructions: arguments_.slice(1).join(" ") },
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        });
      }
      return Promise.resolve({
        status: "unavailable",
        toolCallId: this.#createId(),
        reason: "resume 命令需要 generate 或 edit 操作。",
        suggestion: "请执行 /resume generate 或 /resume edit。",
        reused: false,
      });
    }

    if (normalizedName === "/export") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "content.export",
        input: {
          mode: "selection",
          fileName: arguments_.join(" ") || undefined,
        },
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    if (normalizedName === "/delete") {
      return this.execute({
        entryPoint: "slash",
        sessionId: input.sessionId,
        toolId: "session.delete",
        input: { sessionId: arguments_[0] ?? input.sessionId },
        ...(input.signal === undefined ? {} : { signal: input.signal }),
      });
    }

    return Promise.resolve({
      status: "unavailable",
      toolCallId: this.#createId(),
      reason: `未知命令：${commandName || input.command}`,
      suggestion: "请执行 /help 查看当前可用命令。",
      reused: false,
    });
  }

  resolveInteraction(input: ResolveToolInteractionRequest): Promise<ToolExecutionResult> {
    return this.#executor.resolveInteraction(input);
  }
}
