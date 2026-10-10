import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { createAgent, type Agent } from "@daijob/agent";
import { createModel, type Model } from "@daijob/model";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { LlmConfigError, loadLlmConfig, type LlmConfig } from "./config.js";
import { ProviderService } from "./providers/service.js";
import { protectModelResponse, providerRequestError } from "./providers/model-errors.js";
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
  providers?: ProviderService;
  initialSessions: SessionRecord[];
  initialSessionId: string;
  createConversation?(title?: string, introduction?: string): Promise<SessionRecord>;
  getSession?(sessionId: string): Promise<SessionRecord>;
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
  loadConfig?: () => LlmConfig;
  modelFactory?: (config: LlmConfig) => Model;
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
  const providers = new ProviderService(
    store,
    process.env,
    options.loadConfig ?? (() => config ?? loadLlmConfig()),
  );
  await providers.load();
  const sessions = createSessionService(store);
  const profiles = options.profiles ?? createProfileService(store, { manifest });
  const jobs = options.jobs ?? createJobService(store);
  const resumes = options.resumes ?? createResumeService(store);
  const exports = createContentExportService(store);
  const initialSession = await sessions.getMostRecent();
  async function createConversation(
    title = "自由对话",
    introduction?: string,
  ): Promise<SessionRecord> {
    const session = await sessions.create({
      kind: "agent",
      title,
      ...(profiles.currentProfileId ? { profileId: profiles.currentProfileId } : {}),
    });
    if (introduction) {
      session.turns.push({
        id: crypto.randomUUID(),
        role: "assistant",
        status: "completed",
        content: introduction,
        createdAt: session.createdAt,
      });
      await sessions.save(session);
    }
    return session;
  }
  let loadedModel: Model | undefined;
  let loadedConfig: string | undefined;
  // All AI features share this lazy adapter. Opening local data never needs model configuration.
  const model: Model = {
    supportsToolCalling: true,
    stream(request) {
      request.signal?.throwIfAborted();
      const resolution = providers.resolve();
      if (resolution.status !== "ready") throw new LlmConfigError(resolution.message);
      const signature = JSON.stringify(resolution.config);
      try {
        if (!loadedModel || loadedConfig !== signature) {
          loadedModel = (options.modelFactory ?? createApplicationModel)(resolution.config);
          loadedConfig = signature;
        }
        return protectModelResponse(loadedModel.stream(request));
      } catch (error) {
        throw providerRequestError(error);
      }
    },
  };
  const agent = createAgent({ model, systemPrompt: jobSearchSystemPrompt });
  const profileOrganizer = options.profileOrganizer ?? createProfileOrganizer(model);
  const jobAnalyzer = options.jobAnalyzer ?? createJobAnalyzer(model);
  const resumeGenerator = options.resumeGenerator ?? createResumeGenerator(model);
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
      organizer: profileOrganizer,
      readTemplate: options.readProfileTemplate ?? (() => readProfileTemplate()),
    },
    {
      profiles,
      jobs,
      sourceReader: jobSourceReader,
      analyzer: jobAnalyzer,
    },
    {
      profiles,
      jobs,
      resumes,
      generator: resumeGenerator,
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
    providers,
    initialSessions: await sessions.list(),
    initialSessionId: initialSession?.id ?? "",
    createConversation,
    getSession: (sessionId) => sessions.get(sessionId),
    getConversation,
    async executeCommand(input) {
      const sessionId =
        input.sessionId ||
        (["help", "session.list", "provider.manage"].includes(input.toolId)
          ? ""
          : (await createConversation()).id);
      return trackCommandResult(commands.execute({ ...input, sessionId }));
    },
    async executeSlashCommand(input) {
      const sessionId =
        input.sessionId ||
        (/^\/(help|list|provider)(?:\s|$)/iu.test(input.command)
          ? ""
          : (await createConversation()).id);
      return trackCommandResult(commands.executeSlash({ ...input, sessionId }));
    },
    resolveInteraction(input) {
      return trackCommandResult(commands.resolveInteraction(input));
    },
  };
}
