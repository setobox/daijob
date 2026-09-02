import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createAgent, type Agent } from "@daijob/agent";
import { createModel } from "@daijob/model";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { LlmConfigError, type LlmConfig } from "./config.js";
import type { SessionRecord } from "./domain/index.js";
import {
  createSessionConversation,
  createSessionService,
  type SessionConversation,
} from "./sessions/index.js";
import { discoverDataRoots, LocalDataStore } from "./storage/index.js";
import {
  CommandService,
  createBuiltinToolRegistry,
  ToolExecutor,
  type ExecuteCommandInput,
  type ExecuteSlashCommandInput,
  type ResolveToolInteractionRequest,
  type ToolExecutionResult,
} from "./tools/index.js";

export interface ApplicationRuntime {
  initialSessions: SessionRecord[];
  initialSessionId: string;
  getConversation(sessionId: string): SessionConversation;
  executeCommand(input: ExecuteCommandInput): Promise<ToolExecutionResult>;
  executeSlashCommand(input: ExecuteSlashCommandInput): Promise<ToolExecutionResult>;
  resolveInteraction(input: ResolveToolInteractionRequest): Promise<ToolExecutionResult>;
}

export interface CreateApplicationRuntimeOptions {
  dataRootPath?: string;
  currentDirectory?: string;
  homeDirectory?: string;
}

export function createApplicationAgent(config: LlmConfig): Agent {
  const provider = createOpenAICompatible({
    name: "daijob",
    baseURL: config.baseURL,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
  });

  const model = createModel({
    languageModel: provider.chatModel(config.modelId),
  });

  return createAgent({ model });
}

async function resolveStartupDataRoot({
  dataRootPath,
  currentDirectory = process.cwd(),
  homeDirectory = homedir(),
}: CreateApplicationRuntimeOptions): Promise<string> {
  if (dataRootPath) {
    return resolve(dataRootPath);
  }

  const discovery = await discoverDataRoots({ currentDirectory, homeDirectory });

  if (discovery.kind === "automatic") {
    return discovery.candidate.path;
  }

  const localCandidate = discovery.candidates.find((candidate) => candidate.scope === "local");
  return localCandidate?.path ?? discovery.candidates[0]!.path;
}

export async function createApplicationRuntime(
  config?: LlmConfig,
  options: CreateApplicationRuntimeOptions = {},
): Promise<ApplicationRuntime> {
  const store = new LocalDataStore(await resolveStartupDataRoot(options));
  await store.initialize();
  const sessions = createSessionService(store);
  const initialSession =
    (await sessions.getMostRecent()) ??
    (await sessions.create({ kind: "agent", title: "通用 Agent" }));
  const agent = config ? createApplicationAgent(config) : undefined;
  const conversations = new Map<string, SessionConversation>();
  const registry = createBuiltinToolRegistry();
  const executor = new ToolExecutor(registry, sessions);
  const commands = new CommandService(executor);

  async function trackCommandResult(
    resultPromise: Promise<ToolExecutionResult>,
  ): Promise<ToolExecutionResult> {
    const result = await resultPromise;
    if (result.status === "completed" && result.presentation.kind === "session-deleted") {
      conversations.delete(result.presentation.sessionId);
    }
    return result;
  }

  function getConversation(sessionId: string): SessionConversation {
    if (!agent) {
      throw new LlmConfigError("当前命令未加载 LLM 配置，无法开始对话。");
    }

    const existingConversation = conversations.get(sessionId);

    if (existingConversation) {
      return existingConversation;
    }

    const conversation = createSessionConversation({
      agent,
      sessions,
      sessionId,
    });
    conversations.set(sessionId, conversation);
    return conversation;
  }

  return {
    initialSessions: await sessions.list(),
    initialSessionId: initialSession.id,
    getConversation,
    executeCommand(input) {
      return trackCommandResult(commands.execute(input));
    },
    executeSlashCommand(input) {
      return trackCommandResult(commands.executeSlash(input));
    },
    resolveInteraction(input) {
      return trackCommandResult(commands.resolveInteraction(input));
    },
  };
}
