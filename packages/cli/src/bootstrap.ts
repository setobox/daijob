import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createAgent, type Agent } from "@daijob/agent";
import { createModel, type Model } from "@daijob/model";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { LlmConfigError, type LlmConfig } from "./config.js";
import type { SessionRecord } from "./domain/index.js";
import { createContentExportService } from "./exports/index.js";
import {
  createJobAnalyzer,
  createJobService,
  createJobSourceReader,
  type JobAnalyzer,
  type JobService,
  type JobSourceReader,
} from "./jobs/index.js";
import {
  createProfileOrganizer,
  createProfileService,
  createResumeDocumentExtractor,
  readProfileTemplate,
  type ProfileOrganizer,
  type ProfileService,
  type ResumeDocumentExtractor,
} from "./profiles/index.js";
import { jobSearchSystemPrompt } from "./prompts/index.js";
import {
  createResumeGenerator,
  createResumeService,
  type ResumeGenerator,
  type ResumeService,
} from "./resumes/index.js";
import {
  createSessionConversation,
  createSessionService,
  type SessionConversation,
} from "./sessions/index.js";
import { discoverDataRoots, LocalDataStore } from "./storage/index.js";
import {
  CommandService,
  createAgentTools,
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
  profiles?: ProfileService;
  profileOrganizer?: ProfileOrganizer;
  resumeDocumentExtractor?: ResumeDocumentExtractor;
  jobs?: JobService;
  jobAnalyzer?: JobAnalyzer;
  jobSourceReader?: JobSourceReader;
  readProfileTemplate?: () => Promise<string>;
  resumes?: ResumeService;
  resumeGenerator?: ResumeGenerator;
}

export function createApplicationModel(config: LlmConfig): Model {
  const provider = createOpenAICompatible({
    name: "daijob",
    baseURL: config.baseURL,
    ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
  });

  return createModel({
    languageModel: provider.chatModel(config.modelId),
  });
}

export function createApplicationAgent(config: LlmConfig): Agent {
  return createAgent({
    model: createApplicationModel(config),
    systemPrompt: jobSearchSystemPrompt,
  });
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
  const manifest = await store.initialize();
  const sessions = createSessionService(store);
  const profiles = options.profiles ?? createProfileService(store, { manifest });
  const jobs = options.jobs ?? createJobService(store);
  const resumes = options.resumes ?? createResumeService(store);
  const exports = createContentExportService(store);
  const initialSession =
    (await sessions.getMostRecent()) ??
    (await sessions.create({
      kind: "agent",
      title: "通用 Agent",
      ...(profiles.currentProfileId === undefined ? {} : { profileId: profiles.currentProfileId }),
    }));
  const model = config ? createApplicationModel(config) : undefined;
  const agent = model ? createAgent({ model, systemPrompt: jobSearchSystemPrompt }) : undefined;
  const profileOrganizer =
    options.profileOrganizer ?? (model ? createProfileOrganizer(model) : undefined);
  const jobAnalyzer = options.jobAnalyzer ?? (model ? createJobAnalyzer(model) : undefined);
  const resumeGenerator =
    options.resumeGenerator ?? (model ? createResumeGenerator(model) : undefined);
  const resumeDocumentExtractor =
    options.resumeDocumentExtractor ??
    createResumeDocumentExtractor(options.currentDirectory ?? process.cwd());
  const jobSourceReader =
    options.jobSourceReader ??
    createJobSourceReader(resumeDocumentExtractor, options.currentDirectory ?? process.cwd());
  const conversations = new Map<string, SessionConversation>();
  const registry = createBuiltinToolRegistry(
    {
      profiles,
      extractor: resumeDocumentExtractor,
      ...(profileOrganizer === undefined ? {} : { organizer: profileOrganizer }),
      readTemplate: options.readProfileTemplate ?? (() => readProfileTemplate()),
    },
    {
      profiles,
      jobs,
      sourceReader: jobSourceReader,
      ...(jobAnalyzer === undefined ? {} : { analyzer: jobAnalyzer }),
    },
    {
      profiles,
      jobs,
      resumes,
      ...(resumeGenerator === undefined ? {} : { generator: resumeGenerator }),
    },
    { exports, jobs },
  );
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
      profiles,
      jobs,
      sessions,
      sessionId,
      availableTools: () => createAgentTools(registry, executor, sessionId),
      promptSave: ({ contentId, signal }) =>
        executor.execute({
          toolId: "content.export",
          toolCallId: `save-${contentId}`,
          entryPoint: "tui",
          sessionId,
          input: { mode: "latest", contentIds: [contentId] },
          ...(signal === undefined ? {} : { signal }),
        }),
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
