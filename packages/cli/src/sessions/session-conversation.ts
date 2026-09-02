import type { Agent, AgentEvent, AgentRunOptions } from "@daijob/agent";
import type { ModelMessage } from "@daijob/model";
import { randomUUID } from "node:crypto";
import type { SessionRecord, TurnRecord } from "../domain/index.js";
import type { JobService } from "../jobs/index.js";
import type { ProfileService } from "../profiles/index.js";
import type { SessionService } from "./session-service.js";

export interface SessionConversation {
  readonly sessionId: string;
  run(input: string, options?: AgentRunOptions): AsyncIterable<AgentEvent>;
}

export interface CreateSessionConversationOptions {
  agent: Agent;
  sessions: SessionService;
  sessionId: string;
  profiles?: ProfileService;
  jobs?: JobService;
  now?: () => Date;
  createId?: () => string;
}

function toError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error));
}

export function sessionToModelHistory(session: SessionRecord): ModelMessage[] {
  const messages: ModelMessage[] = [];
  let pendingUserMessage: ModelMessage | undefined;

  for (const turn of session.turns) {
    if (turn.role === "user") {
      pendingUserMessage =
        turn.status === "completed"
          ? {
              role: "user",
              content: turn.content,
            }
          : undefined;
      continue;
    }

    if (turn.role === "assistant") {
      if (pendingUserMessage && turn.status === "completed") {
        messages.push(pendingUserMessage, {
          role: "assistant",
          content: turn.content,
        });
      }

      pendingUserMessage = undefined;
    }
  }

  return messages;
}

function replaceTurn(
  session: SessionRecord,
  turnId: string,
  update: (turn: TurnRecord) => TurnRecord,
  updatedAt: string,
): SessionRecord {
  return {
    ...session,
    updatedAt,
    turns: session.turns.map((turn) => (turn.id === turnId ? update(turn) : turn)),
  };
}

export function createSessionConversation({
  agent,
  sessions,
  sessionId,
  profiles,
  jobs,
  now = () => new Date(),
  createId = randomUUID,
}: CreateSessionConversationOptions): SessionConversation {
  let isRunning = false;

  return {
    sessionId,
    async *run(input, options) {
      const submittedInput = input.trim();

      if (!submittedInput) {
        yield { type: "error", error: new Error("消息不能为空。") };
        return;
      }

      if (isRunning) {
        yield {
          type: "error",
          error: new Error("当前会话正在处理上一条消息，请稍后再试。"),
        };
        return;
      }

      isRunning = true;
      let workingSession: SessionRecord | undefined;
      let assistantTurnId: string | undefined;
      let streamedText = "";
      let reachedTerminalEvent = false;

      try {
        const session = await sessions.get(sessionId);
        const history = sessionToModelHistory(session);
        const profileId = session.profileId ?? profiles?.currentProfileId;
        const profileMarkdown = profileId ? await profiles?.readMarkdown(profileId) : undefined;
        const jobContext = session.jobId ? await jobs?.readContext(session.jobId) : undefined;
        const createdAt = now().toISOString();
        assistantTurnId = createId();
        workingSession = {
          ...session,
          updatedAt: createdAt,
          turns: [
            ...session.turns,
            {
              id: createId(),
              role: "user",
              content: submittedInput,
              status: "completed",
              createdAt,
            },
            {
              id: assistantTurnId,
              role: "assistant",
              content: "",
              status: "interrupted",
              createdAt,
            },
          ],
        };
        await sessions.save(workingSession);

        for await (const event of agent.run(
          {
            input: submittedInput,
            history,
            profileMarkdown,
            jobContext,
            availableTools: [],
          },
          options,
        )) {
          if (event.type === "message.delta") {
            streamedText += event.text;
            yield event;
            continue;
          }

          const updatedAt = now().toISOString();

          if (event.type === "message.completed") {
            workingSession = replaceTurn(
              workingSession,
              assistantTurnId,
              (turn) => ({
                ...turn,
                content: event.text,
                status: "completed",
              }),
              updatedAt,
            );
            await sessions.save(workingSession);
            reachedTerminalEvent = true;
            yield event;
            return;
          }

          workingSession = replaceTurn(
            workingSession,
            assistantTurnId,
            (turn) => ({
              ...turn,
              content: streamedText,
              status: options?.signal?.aborted ? "cancelled" : "failed",
              error: event.error.message,
            }),
            updatedAt,
          );
          await sessions.save(workingSession);
          reachedTerminalEvent = true;
          yield event;
          return;
        }

        if (!reachedTerminalEvent) {
          const error = new Error("智能体未返回完成状态。");
          workingSession = replaceTurn(
            workingSession,
            assistantTurnId,
            (turn) => ({
              ...turn,
              content: streamedText,
              status: "failed",
              error: error.message,
            }),
            now().toISOString(),
          );
          await sessions.save(workingSession);
          yield { type: "error", error };
        }
      } catch (error) {
        const normalizedError = toError(error);

        if (workingSession && assistantTurnId && !reachedTerminalEvent) {
          try {
            workingSession = replaceTurn(
              workingSession,
              assistantTurnId,
              (turn) => ({
                ...turn,
                content: streamedText,
                status: options?.signal?.aborted ? "cancelled" : "failed",
                error: normalizedError.message,
              }),
              now().toISOString(),
            );
            await sessions.save(workingSession);
          } catch {
            // Preserve the original failure; the preflight interrupted turn remains recoverable.
          }
        }

        yield { type: "error", error: normalizedError };
      } finally {
        isRunning = false;
      }
    },
  };
}
