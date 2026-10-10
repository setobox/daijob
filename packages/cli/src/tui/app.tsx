import { Box, Text, useApp, useInput, usePaste, useWindowSize } from "ink";
import type { AgentToolExecutionResult } from "@daijob/agent";
import { useEffect, useReducer, useRef, useState } from "react";
import type { ProviderService, ProviderResolution } from "../providers/service.js";
import { ModelRequestError } from "../providers/model-errors.js";
import { taskEntries, displayTitle, inputTitle } from "./task-entry.js";
import { ProviderWizard } from "./provider-wizard.js";
import { InputField } from "./input-field.js";
import { terminalContentRows } from "./terminal-viewport.js";
import { layoutInput } from "./input-layout.js";
import {
  pendingInteractionSchema,
  sessionRecordSchema,
  type SessionRecord,
} from "../domain/index.js";
import type { SessionConversation } from "../sessions/index.js";
import { formatCliError } from "../cli-errors.js";
import { LlmConfigError } from "../config.js";
import type {
  ExecuteCommandInput,
  ExecuteSlashCommandInput,
  ResolveToolInteractionRequest,
  ToolExecutionResult,
} from "../tools/index.js";
import {
  createInputEditor,
  inputValue,
  insertInput,
  moveInputCursor,
  moveInputCursorTo,
  removeInputBackward,
  removeInputForward,
} from "./input-editor.js";
import { createConversationLines, wrapText, type ConversationLine } from "./conversation-layout.js";
import {
  appReducer,
  createInitialAppState,
  interactionToPage,
  type ConversationPage,
  type NavigationPage,
  type NoticeState,
  type PageState,
} from "./state.js";
import { completeSlashCommand } from "./slash-completion.js";

export type ResolveInteractionInput = ResolveToolInteractionRequest;

export interface AppProps {
  providers?: ProviderService;
  initialSessions: SessionRecord[];
  initialSessionId: string;
  createConversation?(this: void, title?: string, introduction?: string): Promise<SessionRecord>;
  getSession?(this: void, sessionId: string): Promise<SessionRecord>;
  getConversation(this: void, sessionId: string): SessionConversation;
  executeCommand(this: void, input: ExecuteCommandInput): Promise<ToolExecutionResult>;
  executeSlashCommand(this: void, input: ExecuteSlashCommandInput): Promise<ToolExecutionResult>;
  resolveInteraction(this: void, input: ResolveInteractionInput): Promise<ToolExecutionResult>;
  onExit?(this: void): void;
  viewport?: {
    columns: number;
    rows: number;
  };
}

interface PendingAgentInteraction {
  sessionId: string;
  interactionId: string;
  resolve(result: AgentToolExecutionResult): void;
  reject(error: unknown): void;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getConversationErrorMessage(error: unknown): string {
  if (error instanceof LlmConfigError) {
    return error.message;
  }
  return getErrorMessage(error);
}

function Notice({ notice }: { notice: NoticeState | undefined }) {
  if (!notice) {
    return null;
  }

  const color =
    notice.tone === "success"
      ? "green"
      : notice.tone === "warning"
        ? "yellow"
        : notice.tone === "error"
          ? "red"
          : "cyan";
  return <Text color={color}>{notice.text}</Text>;
}

interface HomeViewProps {
  sessions: SessionRecord[];
  selectedIndex: number;
  focus: "input" | "tasks" | "sessions";
  history: boolean;
  availableRows: number;
}
function HomeView({ sessions, selectedIndex, focus, history, availableRows }: HomeViewProps) {
  if (!history && availableRows < 6) {
    const selectedSession = sessions[selectedIndex];
    return (
      <Box flexDirection="column" flexShrink={0}>
        {focus === "sessions" ? (
          <Text color="cyan" wrap="truncate-end">
            ›{" "}
            {selectedIndex === Math.min(3, sessions.length)
              ? "查看全部"
              : displayTitle(selectedSession?.title ?? "查看全部")}
          </Text>
        ) : (
          <Text {...(focus === "tasks" ? { color: "cyan" as const } : {})} wrap="truncate-end">
            {focus === "tasks" ? "› " : "  "}
            {taskEntries[focus === "tasks" ? selectedIndex : 0]?.title}
          </Text>
        )}
        {availableRows > 1 ? (
          <Text dimColor wrap="truncate-end">
            {focus === "sessions" ? "Enter 打开 · Esc 首页" : "Tab 切换任务与最近记录"}
          </Text>
        ) : null}
      </Box>
    );
  }
  const short = availableRows < 10;
  const recent = history ? sessions : sessions.slice(0, 3);
  const count = Math.max(1, availableRows - (history ? 1 : short ? 4 : 7));
  const start = Math.max(0, (focus === "sessions" ? selectedIndex : 0) - count + 1);
  const visible = recent.slice(start, start + count);
  return (
    <Box flexDirection="column" overflow="hidden">
      {!history ? (
        <>
          <Text dimColor>任务捷径</Text>
          {taskEntries.map((task, index) =>
            !short || (focus === "tasks" ? index === selectedIndex : index === 0) ? (
              <Text
                key={task.title}
                {...(focus === "tasks" && index === selectedIndex
                  ? { color: "cyan" as const }
                  : {})}
                wrap="truncate-end"
              >
                {focus === "tasks" && index === selectedIndex ? "› " : "  "}
                {task.title}
              </Text>
            ) : null,
          )}
        </>
      ) : null}
      <Text bold>{history ? "历史记录" : "最近记录"}</Text>
      {recent.length === 0 ? (
        <Text dimColor>还没有任务，直接输入即可开始。</Text>
      ) : (
        visible.map((session, offset) => {
          const selected = focus === "sessions" && start + offset === selectedIndex;
          return (
            <Text
              key={session.id}
              {...(selected ? { color: "cyan" as const } : {})}
              aria-label={`${selected ? "已选择" : "未选择"} ${displayTitle(session.title)}`}
              wrap="truncate-end"
            >
              {selected ? "› " : "  "}
              {displayTitle(session.title)}
            </Text>
          );
        })
      )}
      {!history ? (
        <Text
          {...(focus === "sessions" && selectedIndex === recent.length
            ? { color: "cyan" as const }
            : {})}
        >
          {focus === "sessions" && selectedIndex === recent.length ? "› " : "  "}查看全部
        </Text>
      ) : null}
    </Box>
  );
}

interface ConversationViewProps {
  session: SessionRecord | undefined;
  lines: ConversationLine[];
  scrollOffset: number;
  visibleLineCount: number;
}

function ConversationView({
  session,
  lines,
  scrollOffset,
  visibleLineCount,
}: ConversationViewProps) {
  const endIndex = Math.max(0, lines.length - scrollOffset);
  const startIndex = Math.max(0, endIndex - visibleLineCount);
  const visibleLines = lines.slice(startIndex, endIndex);

  return (
    <Box flexDirection="column" flexGrow={1} overflow="hidden">
      <Text bold>{displayTitle(session?.title ?? "对话")}</Text>
      {startIndex > 0 ? <Text dimColor>PageUp 查看更早内容</Text> : null}
      <Text> </Text>
      {visibleLines.length === 0 ? (
        <Text dimColor>还没有对话，直接输入即可开始。</Text>
      ) : (
        visibleLines.map((line, index) => {
          const color =
            line.tone === "user" || line.tone === "info"
              ? "cyan"
              : line.tone === "warning"
                ? "yellow"
                : line.tone === "error"
                  ? "red"
                  : undefined;
          return (
            <Text key={`${startIndex + index}:${line.text}`} {...(color ? { color } : {})}>
              {line.text || " "}
            </Text>
          );
        })
      )}
      {scrollOffset > 0 ? <Text dimColor>PageDown 返回较新内容</Text> : null}
    </Box>
  );
}

function ConfirmView({ page }: { page: Extract<PageState, { kind: "confirm" }> }) {
  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      aria-role="radiogroup"
      aria-label={page.interaction.title}
    >
      <Text bold>{page.interaction.title}</Text>
      <Text>{page.interaction.message}</Text>
      <Text> </Text>
      <Text {...(page.selected === "confirm" ? { color: "cyan" as const } : {})}>
        {page.selected === "confirm" ? "› " : "  "}
        {page.interaction.confirmLabel ?? "确认"}
      </Text>
      <Text {...(page.selected === "cancel" ? { color: "cyan" as const } : {})}>
        {page.selected === "cancel" ? "› " : "  "}
        {page.interaction.cancelLabel ?? "取消"}
      </Text>
    </Box>
  );
}

function SelectView({ page }: { page: Extract<PageState, { kind: "select" }> }) {
  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      aria-role="listbox"
      aria-label={page.interaction.title}
    >
      <Text bold>{page.interaction.title}</Text>
      <Text>{page.interaction.message}</Text>
      <Text> </Text>
      {page.interaction.options.map((option, index) => {
        const selected = index === page.selectedIndex;
        return (
          <Box key={option.id} flexDirection="column" aria-role="option" aria-state={{ selected }}>
            <Text {...(selected ? { color: "cyan" as const } : {})}>
              {selected ? "› " : "  "}
              {option.label}
            </Text>
            {option.description ? <Text dimColor> {option.description}</Text> : null}
          </Box>
        );
      })}
    </Box>
  );
}

function MultiSelectView({ page }: { page: Extract<PageState, { kind: "multi-select" }> }) {
  return (
    <Box
      flexDirection="column"
      flexGrow={1}
      aria-role="listbox"
      aria-label={page.interaction.title}
      aria-state={{ multiselectable: true }}
    >
      <Text bold>{page.interaction.title}</Text>
      <Text>{page.interaction.message}</Text>
      <Text> </Text>
      {page.interaction.options.map((option, index) => {
        const focused = index === page.selectedIndex;
        const checked = page.selectedIds.includes(option.id);
        return (
          <Box
            key={option.id}
            aria-role="checkbox"
            aria-label={option.label}
            aria-state={{ checked, selected: focused }}
          >
            <Text {...(focused ? { color: "cyan" as const } : {})}>
              {focused ? "› " : "  "}[{checked ? "x" : " "}] {option.label}
            </Text>
          </Box>
        );
      })}
    </Box>
  );
}

function FormView({ page }: { page: Extract<PageState, { kind: "form" }> }) {
  const field = page.interaction.fields[page.selectedIndex];

  return (
    <Box flexDirection="column" flexGrow={1} overflow="hidden">
      <Text bold>{page.interaction.title}</Text>
      <Text>{page.interaction.message}</Text>
      <Text> </Text>
      {page.interaction.fields.map((candidate, index) => {
        const selected = index === page.selectedIndex;
        const value = selected ? "正在编辑" : page.values[candidate.id] ? "已填写" : "未填写";
        return (
          <Text key={candidate.id} {...(selected ? { color: "cyan" as const } : {})}>
            {selected ? "› " : "  "}
            {candidate.label}
            {candidate.required ? " *" : ""} · {value}
          </Text>
        );
      })}
      <Text> </Text>
      {field?.description ? <Text dimColor>{field.description}</Text> : null}
    </Box>
  );
}

function OverlayView({ page }: { page: PageState }) {
  if (page.kind === "confirm") {
    return <ConfirmView page={page} />;
  }

  if (page.kind === "select") {
    return <SelectView page={page} />;
  }

  if (page.kind === "multi-select") {
    return <MultiSelectView page={page} />;
  }

  if (page.kind === "form") {
    return <FormView page={page} />;
  }

  if (page.kind === "loading") {
    return (
      <Box flexDirection="column" flexGrow={1} aria-role="progressbar" aria-state={{ busy: true }}>
        <Text color="cyan">{page.message}</Text>
      </Box>
    );
  }

  if (page.kind === "error") {
    return (
      <Box flexDirection="column" flexGrow={1}>
        <Text color="red">错误：{page.message}</Text>
        <Text dimColor>按 Enter 或左方向键返回。</Text>
      </Box>
    );
  }

  return null;
}

function navigationPageFor(page: PageState): NavigationPage {
  if (page.kind === "home" || page.kind === "conversation") {
    return page;
  }

  return page.returnPage;
}

export function App({
  providers,
  initialSessions,
  initialSessionId,
  createConversation,
  getSession,
  getConversation,
  executeCommand,
  executeSlashCommand,
  resolveInteraction,
  onExit,
  viewport,
}: AppProps) {
  const { exit } = useApp();
  const windowSize = useWindowSize();
  const columns = Math.max(20, viewport?.columns ?? windowSize.columns ?? 80);
  const rows = terminalContentRows(viewport?.rows ?? windowSize.rows ?? 24);
  const compact = columns < 60;
  const [state, dispatch] = useReducer(
    appReducer,
    createInitialAppState(initialSessions, initialSessionId),
  );
  const maximumInputRows = Math.max(1, Math.min(state.page.kind === "form" ? 5 : 3, rows - 11));
  const inputRows = layoutInput(state.input, columns - (compact ? 0 : 2) - 6, maximumInputRows)
    .lines.length;
  const visibleLineCount = Math.max(1, rows - (compact ? 12 : 10) - inputRows);
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const pendingAgentInteraction = useRef<PendingAgentInteraction | undefined>(undefined);
  const nextTurnId = useRef(0);
  const submitting = useRef(false);
  const [lastModelError, setLastModelError] = useState<ModelRequestError | undefined>();
  const [providerOpen, setProviderOpen] = useState(false);
  const [providerReason, setProviderReason] = useState<
    Exclude<ProviderResolution, { status: "ready" }> | undefined
  >();
  const inputActive =
    !providerOpen &&
    !state.isRunning &&
    ((state.page.kind === "home" && state.page.focus === "input") ||
      (state.page.kind === "conversation" && state.page.focus === "input") ||
      state.page.kind === "form");

  useEffect(
    () => () => {
      activeRequest.current?.abort();
      pendingAgentInteraction.current?.reject(
        activeRequest.current?.signal.reason ?? new Error("请求已取消。"),
      );
      pendingAgentInteraction.current = undefined;
    },
    [],
  );

  const activeConversationTurns =
    state.page.kind === "conversation" ? (state.transcripts[state.page.sessionId] ?? []) : [];
  const activeConversationLines = createConversationLines(
    activeConversationTurns,
    Math.max(1, columns - (compact ? 0 : 2)),
  );
  const messageLines =
    state.page.kind === "message" ? wrapText(state.page.message, columns - (compact ? 0 : 2)) : [];
  const messagePageRows = Math.max(1, rows - (compact ? 6 : 4));
  const maximumScroll =
    state.page.kind === "message"
      ? Math.max(0, messageLines.length - messagePageRows)
      : Math.max(0, activeConversationLines.length - visibleLineCount);

  useEffect(() => {
    dispatch({ type: "scroll.clamp", maximum: maximumScroll });
  }, [maximumScroll, rows]);

  usePaste(
    (text) => {
      dispatch({ type: "input.set", input: insertInput(state.input, text) });
    },
    { isActive: inputActive },
  );

  function openSession(sessionId: string) {
    const session = state.sessions.find((candidate) => candidate.id === sessionId);
    if (!session) {
      dispatch({
        type: "notice.set",
        notice: { tone: "error", text: "找不到所选会话。" },
      });
      return;
    }

    const conversationPage: ConversationPage = {
      kind: "conversation",
      sessionId,
      focus: "input",
      scrollOffset: 0,
    };
    dispatch({ type: "conversation.open", sessionId });

    if (session.pendingInteraction) {
      dispatch({
        type: "page.set",
        page: interactionToPage(sessionId, session.pendingInteraction, conversationPage),
      });
    }
  }

  async function runConversation(
    sessionId: string,
    turnId: string,
    submittedInput: string,
    controller: AbortController,
  ) {
    setLastModelError(undefined);
    let completedText: string | undefined;
    let completionNotice: NoticeState | undefined;
    try {
      for await (const event of getConversation(sessionId).run(submittedInput, {
        signal: controller.signal,
        requestInteraction: ({ interaction }) => {
          const parsedInteraction = pendingInteractionSchema.safeParse(interaction);
          if (!parsedInteraction.success) {
            return Promise.reject(new Error("模型工具返回了无法识别的交互请求。"));
          }
          if (pendingAgentInteraction.current) {
            return Promise.reject(new Error("当前已有待处理的 Agent 交互。"));
          }

          const returnPage: ConversationPage = {
            kind: "conversation",
            sessionId,
            focus: "input",
            scrollOffset: 0,
          };
          dispatch({
            type: "interaction.requested",
            sessionId,
            interaction: parsedInteraction.data,
            returnPage,
          });
          return new Promise<AgentToolExecutionResult>((resolve, reject) => {
            pendingAgentInteraction.current = {
              sessionId,
              interactionId: parsedInteraction.data.id,
              resolve,
              reject,
            };
          });
        },
      })) {
        if (event.type === "message.delta") {
          dispatch({
            type: "message.delta",
            sessionId,
            turnId,
            text: event.text,
          });
          continue;
        }

        if (event.type === "message.completed") {
          completedText = event.text;
          continue;
        }

        if (event.type === "tool.status") {
          if (
            event.status === "completed" &&
            typeof event.presentation === "object" &&
            event.presentation !== null &&
            "session" in event.presentation
          ) {
            const session = sessionRecordSchema.safeParse(event.presentation.session);
            if (session.success) {
              dispatch({ type: "session.registered", session: session.data });
            }
          }
          dispatch({
            type: "notice.set",
            notice: {
              tone:
                event.status === "completed"
                  ? "success"
                  : event.status === "failed"
                    ? "error"
                    : "info",
              text: event.message,
            },
          });
          if (
            event.status === "completed" &&
            typeof event.presentation === "object" &&
            event.presentation !== null &&
            "kind" in event.presentation &&
            event.presentation.kind === "content-exported"
          ) {
            completionNotice = { tone: "success", text: event.message };
          }
          continue;
        }

        if (
          event.type === "interaction.resolved" &&
          event.toolCallId.startsWith("save-") &&
          (event.outcome === "rejected" || event.outcome === "cancelled")
        ) {
          completionNotice = {
            tone: "warning",
            text: event.outcome === "rejected" ? "已暂不保存。" : "已取消保存。",
          };
          continue;
        }

        if (event.type !== "error") {
          continue;
        }

        dispatch({
          type: "message.failed",
          sessionId,
          turnId,
          status: controller.signal.aborted ? "cancelled" : "error",
          ...(controller.signal.aborted ? {} : { error: getConversationErrorMessage(event.error) }),
        });
        if (event.error instanceof ModelRequestError) setLastModelError(event.error);
        return;
      }

      if (completedText !== undefined) {
        if (getSession) {
          const session = await getSession(sessionId).catch(() => undefined);
          if (session) dispatch({ type: "session.registered", session });
        }
        dispatch({ type: "message.completed", sessionId, turnId, text: completedText });
        if (completionNotice) {
          dispatch({ type: "notice.set", notice: completionNotice });
        }
      }
    } catch (error) {
      if (error instanceof ModelRequestError) setLastModelError(error);
      dispatch({
        type: "message.failed",
        sessionId,
        turnId,
        status: controller.signal.aborted ? "cancelled" : "error",
        ...(controller.signal.aborted ? {} : { error: getConversationErrorMessage(error) }),
      });
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = undefined;
      }
    }
  }

  function submitInput() {
    if (submitting.current || activeRequest.current) return;
    submitting.current = true;
    void executeSubmission()
      .catch((error: unknown) => showToolError(error, navigationPageFor(state.page)))
      .finally(() => {
        submitting.current = false;
      });
  }
  async function newTask(title: string, introduction?: string): Promise<SessionRecord> {
    if (!createConversation) throw new Error("当前运行环境不能创建任务。");
    const session = await createConversation(title, introduction);
    dispatch({ type: "session.registered", session });
    return session;
  }
  function selectHomeEntry() {
    if (state.page.kind !== "home" || submitting.current) return;
    if (state.page.focus === "tasks") {
      const task = taskEntries[state.page.selectedIndex];
      if (!task) return;
      submitting.current = true;
      void newTask(task.title, task.introduction)
        .then((session) => dispatch({ type: "conversation.open", sessionId: session.id }))
        .catch((error: unknown) => showToolError(error, navigationPageFor(state.page)))
        .finally(() => {
          submitting.current = false;
        });
    } else if (state.page.focus === "sessions") {
      if (!state.page.history && state.page.selectedIndex === Math.min(3, state.sessions.length)) {
        dispatch({
          type: "page.set",
          page: { kind: "home", history: true, focus: "sessions", selectedIndex: 0 },
        });
      } else {
        const session = state.sessions[state.page.selectedIndex];
        if (session) openSession(session.id);
      }
    }
  }
  async function executeSubmission() {
    if (state.isRunning || providerOpen || activeRequest.current) {
      return;
    }

    const submittedInput = inputValue(state.input).trim();
    if (!submittedInput) {
      return;
    }

    const naturalLanguage = !submittedInput.startsWith("/");
    const resolution = naturalLanguage ? providers?.resolve() : undefined;
    if (naturalLanguage && resolution && resolution.status !== "ready") {
      setProviderReason(resolution);
      setProviderOpen(true);
      return;
    }
    let sessionId = state.page.kind === "conversation" ? state.page.sessionId : "";
    if (!sessionId && naturalLanguage) sessionId = (await newTask(inputTitle(submittedInput))).id;
    if (!sessionId && !/^\/(help|list|provider)(?:\s|$)/iu.test(submittedInput)) {
      sessionId = (await newTask("自由对话")).id;
    }
    const session = state.sessions.find((candidate) => candidate.id === sessionId);

    if (session?.pendingInteraction && submittedInput.toLowerCase() !== "/provider") {
      openSession(sessionId);
      return;
    }

    if (submittedInput.startsWith("/")) {
      const returnPage = navigationPageFor(state.page);
      const controller = new AbortController();
      activeRequest.current = controller;
      dispatch({
        type: "page.set",
        page: {
          kind: "loading",
          message: submittedInput.startsWith("/add")
            ? "正在分析简历…"
            : submittedInput.startsWith("/job")
              ? "正在分析 JD…"
              : submittedInput.startsWith("/resume")
                ? "正在准备简历…"
                : submittedInput.startsWith("/export")
                  ? "正在准备导出…"
                  : "正在执行命令…",
          returnPage,
        },
      });
      void Promise.resolve()
        .then(() =>
          executeSlashCommand({ command: submittedInput, sessionId, signal: controller.signal }),
        )
        .then((result) => {
          if (
            !controller.signal.aborted &&
            result.status === "failed" &&
            result.error instanceof LlmConfigError &&
            providers
          ) {
            const resolution = providers.resolve();
            if (resolution.status !== "ready") {
              dispatch({ type: "page.set", page: returnPage });
              dispatch({ type: "input.set", input: createInputEditor(submittedInput) });
              setProviderReason(resolution);
              setProviderOpen(true);
              return;
            }
          }
          if (!controller.signal.aborted) {
            if (result.status === "completed") dispatch({ type: "draft.clear", page: returnPage });
            applyToolResult(result, returnPage, sessionId);
          }
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) {
            dispatch({ type: "page.set", page: returnPage });
            dispatch({
              type: "notice.set",
              notice: { tone: "warning", text: "请求已取消。" },
            });
            return;
          }
          showToolError(error, returnPage);
        })
        .finally(() => {
          if (activeRequest.current === controller) {
            activeRequest.current = undefined;
          }
        });
      return;
    }

    if (resolution && resolution.status !== "ready") {
      setProviderReason(resolution);
      setProviderOpen(true);
      return;
    }
    const turnId = `runtime-${nextTurnId.current}`;
    nextTurnId.current += 1;
    const controller = new AbortController();
    activeRequest.current = controller;
    dispatch({
      type: "message.started",
      sessionId,
      turn: {
        id: turnId,
        input: submittedInput,
        response: "",
        status: "running",
      },
    });
    void runConversation(sessionId, turnId, submittedInput, controller);
  }

  function returnFromPage() {
    if (state.page.kind === "conversation") {
      dispatch({ type: "home.open" });
      return;
    }

    if (
      state.page.kind === "confirm" ||
      state.page.kind === "select" ||
      state.page.kind === "multi-select" ||
      state.page.kind === "form" ||
      state.page.kind === "loading" ||
      state.page.kind === "message" ||
      state.page.kind === "error"
    ) {
      dispatch({ type: "page.set", page: state.page.returnPage });
      return;
    }

    if (state.page.kind === "home" && state.page.history) dispatch({ type: "home.open" });
  }

  function abortActiveRequest() {
    activeRequest.current?.abort();
    pendingAgentInteraction.current?.reject(
      activeRequest.current?.signal.reason ?? new Error("请求已取消。"),
    );
    pendingAgentInteraction.current = undefined;
  }

  function handleEscape() {
    if (activeRequest.current || state.isRunning) {
      abortActiveRequest();
      if ("returnPage" in state.page) dispatch({ type: "page.set", page: state.page.returnPage });
      return;
    }
    if (
      state.page.kind === "confirm" ||
      state.page.kind === "select" ||
      state.page.kind === "multi-select" ||
      state.page.kind === "form"
    ) {
      resolveCurrentInteraction(state.page.kind === "confirm" ? false : undefined);
      return;
    }
    returnFromPage();
  }

  function handleExit() {
    if (activeRequest.current || state.isRunning) {
      handleEscape();
      return;
    }
    onExit?.();
    exit();
  }

  function handleDelete() {
    if (
      state.page.kind !== "home" ||
      state.page.focus !== "sessions" ||
      submitting.current ||
      state.isRunning ||
      activeRequest.current
    )
      return;
    const session = state.sessions[state.page.selectedIndex];
    if (!session || (!state.page.history && state.page.selectedIndex >= 3)) return;
    const returnPage = state.page;
    submitting.current = true;
    void Promise.resolve()
      .then(() =>
        executeCommand({
          entryPoint: "tui",
          sessionId: session.id,
          toolId: "session.delete",
          input: { sessionId: session.id },
        }),
      )
      .then((result) => applyToolResult(result, returnPage, session.id))
      .catch((error: unknown) => showToolError(error, returnPage))
      .finally(() => {
        submitting.current = false;
      });
  }

  function showToolError(error: unknown, returnPage: NavigationPage) {
    if (error instanceof ModelRequestError) setLastModelError(error);
    dispatch({
      type: "page.set",
      page: {
        kind: "error",
        message: formatCliError(error),
        returnPage,
      },
    });
  }

  function applyToolResult(
    result: ToolExecutionResult,
    returnPage: NavigationPage,
    ownerSessionId: string,
  ) {
    if (result.status === "interaction-required") {
      dispatch({
        type: "interaction.requested",
        sessionId: ownerSessionId,
        interaction: result.interaction,
        returnPage,
      });
      return;
    }

    if (result.status === "completed") {
      const presentation = result.presentation;
      if (presentation.kind === "provider-open") {
        dispatch({ type: "page.set", page: returnPage });
        setProviderReason(undefined);
        setProviderOpen(true);
        return;
      }
      if (presentation.kind === "session-list") {
        dispatch({ type: "sessions.replaced", sessions: presentation.sessions });
        return;
      }

      if (presentation.kind === "session-opened") {
        dispatch({ type: "session.added", session: presentation.session });
        dispatch({
          type: "notice.set",
          notice: { tone: "success", text: presentation.message },
        });
        return;
      }

      if (presentation.kind === "session-deleted") {
        dispatch({ type: "session.deleted", sessionId: presentation.sessionId });
        return;
      }

      if (presentation.kind === "profile-created") {
        dispatch({ type: "session.added", session: presentation.session });
        dispatch({
          type: "notice.set",
          notice: {
            tone: "success",
            text: `个人信息已保存至 ${presentation.markdownPath}`,
          },
        });
        return;
      }

      if (presentation.kind === "profile-refreshed") {
        dispatch({ type: "page.set", page: returnPage });
        dispatch({
          type: "notice.set",
          notice: {
            tone: "success",
            text: `个人信息已刷新：${presentation.markdownPath}`,
          },
        });
        return;
      }

      if (presentation.kind === "job-created") {
        dispatch({ type: "session.added", session: presentation.session });
        dispatch({
          type: "notice.set",
          notice: {
            tone: "success",
            text: `Job 已创建，JD 保存至 ${presentation.jdPath}`,
          },
        });
        return;
      }

      if (presentation.kind === "resume-created") {
        dispatch({ type: "page.set", page: returnPage });
        dispatch({
          type: "notice.set",
          notice: {
            tone: "success",
            text: `简历已生成：${presentation.markdownPath}`,
          },
        });
        return;
      }

      if (presentation.kind === "content-exported") {
        dispatch({ type: "page.set", page: returnPage });
        dispatch({
          type: "notice.set",
          notice: { tone: "success", text: `已保存至 ${presentation.markdownPath}` },
        });
        return;
      }

      if (presentation.kind === "message" && presentation.message.includes("\n")) {
        dispatch({
          type: "page.set",
          page: { kind: "message", message: presentation.message, scrollOffset: 0, returnPage },
        });
        dispatch({ type: "notice.set", notice: undefined });
        return;
      }
      dispatch({ type: "page.set", page: returnPage });
      dispatch({
        type: "notice.set",
        notice: { tone: "success", text: presentation.message },
      });
      return;
    }

    if (result.status === "rejected" || result.status === "cancelled") {
      dispatch({ type: "page.set", page: returnPage });
      dispatch({
        type: "notice.set",
        notice: {
          tone: "warning",
          text: result.status === "rejected" ? "已拒绝执行。" : "已取消执行。",
        },
      });
      return;
    }

    if (result.status === "failed" && result.error instanceof ModelRequestError)
      setLastModelError(result.error);
    const message =
      result.status === "unavailable"
        ? [result.reason, result.suggestion].filter(Boolean).join("\n")
        : result.message;
    if (result.status === "failed" && result.error instanceof LlmConfigError && providers) {
      const resolution = providers.resolve();
      if (resolution.status !== "ready") {
        dispatch({ type: "page.set", page: returnPage });
        setProviderReason(resolution);
        setProviderOpen(true);
        return;
      }
    }
    dispatch({
      type: "page.set",
      page: { kind: "error", message, returnPage },
    });
  }

  function resolveCurrentInteraction(value: unknown) {
    if (
      state.page.kind !== "confirm" &&
      state.page.kind !== "select" &&
      state.page.kind !== "multi-select" &&
      state.page.kind !== "form"
    ) {
      return;
    }

    const page = state.page;
    dispatch({
      type: "page.set",
      page: { kind: "loading", message: "正在确认选择…", returnPage: page.returnPage },
    });
    void Promise.resolve()
      .then(() =>
        resolveInteraction({
          sessionId: page.sessionId,
          interactionId: page.interaction.id,
          value,
        }),
      )
      .then((result) => {
        dispatch({
          type: "interaction.resolved",
          sessionId: page.sessionId,
          interactionId: page.interaction.id,
        });
        const pending = pendingAgentInteraction.current;
        if (
          pending?.sessionId === page.sessionId &&
          pending.interactionId === page.interaction.id
        ) {
          pendingAgentInteraction.current = undefined;
          if (result.status === "completed") {
            if (
              result.presentation.kind === "session-opened" ||
              result.presentation.kind === "profile-created" ||
              result.presentation.kind === "job-created"
            ) {
              dispatch({ type: "session.registered", session: result.presentation.session });
            }
          }
          pending.resolve(result);
          return;
        }
        applyToolResult(result, page.returnPage, page.sessionId);
      })
      .catch((error: unknown) => {
        const pending = pendingAgentInteraction.current;
        if (
          pending?.sessionId === page.sessionId &&
          pending.interactionId === page.interaction.id
        ) {
          pendingAgentInteraction.current = undefined;
          pending.reject(error);
        }
        showToolError(error, page.returnPage);
      });
  }

  function submitOverlay() {
    if (state.page.kind === "confirm") {
      resolveCurrentInteraction(state.page.selected === "confirm");
      return;
    }

    if (state.page.kind === "select") {
      resolveCurrentInteraction(state.page.interaction.options[state.page.selectedIndex]?.id);
      return;
    }

    if (state.page.kind === "multi-select") {
      const selectedCount = state.page.selectedIds.length;
      const minimum = state.page.interaction.minimumSelections ?? 0;
      const maximum = state.page.interaction.maximumSelections ?? Number.POSITIVE_INFINITY;

      if (selectedCount < minimum || selectedCount > maximum) {
        dispatch({
          type: "notice.set",
          notice: {
            tone: "warning",
            text: `请选择 ${minimum} 至 ${maximum} 项。`,
          },
        });
        return;
      }

      resolveCurrentInteraction(state.page.selectedIds);
      return;
    }

    if (state.page.kind === "form") {
      const currentField = state.page.interaction.fields[state.page.selectedIndex];
      const values = currentField
        ? { ...state.page.values, [currentField.id]: inputValue(state.input) }
        : state.page.values;
      const missingField = state.page.interaction.fields.find(
        (field) => field.required && !(values[field.id] ?? "").trim(),
      );
      if (missingField) {
        dispatch({
          type: "notice.set",
          notice: { tone: "warning", text: `请填写「${missingField.label}」。` },
        });
        return;
      }

      resolveCurrentInteraction(values);
    }
  }

  useInput(
    (character, key) => {
      if (key.ctrl && character === "p" && !activeRequest.current && providers) {
        setProviderOpen(true);
        return;
      }
      if (key.ctrl && character === "d" && !activeRequest.current && lastModelError) {
        dispatch({
          type: "page.set",
          page: {
            kind: "message",
            message: lastModelError.details,
            scrollOffset: 0,
            returnPage: navigationPageFor(state.page),
          },
        });
        return;
      }
      if (key.ctrl && character.toLowerCase() === "c") {
        handleExit();
        return;
      }

      if (key.ctrl && character.toLowerCase() === "x") {
        handleDelete();
        return;
      }

      if (key.escape) {
        handleEscape();
        return;
      }

      if (state.page.kind === "loading") {
        return;
      }

      if (state.page.kind === "message") {
        if (key.pageUp || key.pageDown || key.upArrow || key.downArrow) {
          dispatch({
            type: "scroll.by",
            delta: key.pageUp
              ? -messagePageRows
              : key.pageDown
                ? messagePageRows
                : key.upArrow
                  ? -1
                  : 1,
            maximum: maximumScroll,
          });
        } else if (key.return || key.leftArrow)
          dispatch({ type: "page.set", page: state.page.returnPage });
        return;
      }

      if (state.page.kind === "error") {
        if (key.return || key.leftArrow) {
          dispatch({ type: "page.set", page: state.page.returnPage });
        }
        return;
      }

      if (state.page.kind === "form") {
        if (key.upArrow || key.downArrow) {
          dispatch({ type: "form.move", delta: key.upArrow ? -1 : 1 });
        } else if (key.return) {
          submitOverlay();
        } else if (key.leftArrow || key.rightArrow) {
          dispatch({
            type: "input.set",
            input: moveInputCursor(state.input, key.leftArrow ? -1 : 1),
          });
        } else if (key.home || key.end) {
          dispatch({
            type: "input.set",
            input: moveInputCursorTo(state.input, key.home ? "start" : "end"),
          });
        } else if (key.backspace || key.delete) {
          dispatch({
            type: "input.set",
            input: key.backspace
              ? removeInputBackward(state.input)
              : removeInputForward(state.input),
          });
        } else if (character && !key.ctrl && !key.meta) {
          dispatch({ type: "input.set", input: insertInput(state.input, character) });
        }
        return;
      }

      if (
        state.page.kind === "confirm" ||
        state.page.kind === "select" ||
        state.page.kind === "multi-select"
      ) {
        if (key.upArrow || key.downArrow) {
          dispatch({ type: "overlay.move", delta: key.upArrow ? -1 : 1 });
        } else if (state.page.kind === "multi-select" && character === " ") {
          dispatch({ type: "multi-select.toggle" });
        } else if (key.return || key.rightArrow) {
          submitOverlay();
        } else if (key.leftArrow) {
          resolveCurrentInteraction(state.page.kind === "confirm" ? false : undefined);
        }
        return;
      }

      if (state.page.kind === "conversation" && (key.pageUp || key.pageDown)) {
        dispatch({
          type: "scroll.by",
          delta: key.pageUp ? visibleLineCount : -visibleLineCount,
          maximum: maximumScroll,
        });
        return;
      }

      if (key.tab) {
        if (inputActive) {
          const completion = completeSlashCommand(inputValue(state.input));
          if (completion) {
            dispatch({ type: "input.set", input: createInputEditor(completion.value) });
            dispatch({
              type: "notice.set",
              notice: {
                tone: completion.candidates.length === 0 ? "warning" : "info",
                text:
                  completion.candidates.length === 0
                    ? "没有匹配的斜杠命令；输入 /help 查看帮助。"
                    : completion.candidates.join("  "),
              },
            });
            return;
          }
        }
        dispatch({ type: "focus.toggle" });
        return;
      }

      if (state.isRunning) {
        return;
      }

      if (
        state.page.kind === "home" &&
        state.page.focus !== "input" &&
        (key.upArrow || key.downArrow)
      ) {
        dispatch({ type: "home.move", delta: key.upArrow ? -1 : 1 });
        return;
      }

      if (key.leftArrow) {
        if (
          (state.page.kind === "home" && state.page.focus === "input") ||
          (state.page.kind === "conversation" && state.page.focus === "input")
        ) {
          dispatch({ type: "input.set", input: moveInputCursor(state.input, -1) });
        } else if (state.page.kind === "conversation") {
          dispatch({ type: "home.open" });
        }
        return;
      }

      if (key.rightArrow) {
        if (
          (state.page.kind === "home" && state.page.focus === "input") ||
          (state.page.kind === "conversation" && state.page.focus === "input")
        ) {
          dispatch({ type: "input.set", input: moveInputCursor(state.input, 1) });
        } else if (state.page.kind === "home") {
          selectHomeEntry();
        } else {
          dispatch({ type: "focus.toggle" });
        }
        return;
      }

      if (key.home || key.end) {
        if (inputActive) {
          dispatch({
            type: "input.set",
            input: moveInputCursorTo(state.input, key.home ? "start" : "end"),
          });
        }
        return;
      }

      if (key.return) {
        if (state.page.kind === "home" && state.page.focus !== "input") {
          selectHomeEntry();
        } else if (state.page.kind === "conversation" && state.page.focus === "transcript") {
          dispatch({ type: "focus.toggle" });
        } else {
          submitInput();
        }
        return;
      }

      if (key.backspace || key.delete) {
        if (inputActive) {
          dispatch({
            type: "input.set",
            input: key.backspace
              ? removeInputBackward(state.input)
              : removeInputForward(state.input),
          });
        }
        return;
      }

      if (character && !key.ctrl && !key.meta) {
        if (
          (state.page.kind === "home" && state.page.focus !== "input") ||
          (state.page.kind === "conversation" && state.page.focus === "transcript")
        ) {
          if (state.page.kind === "home")
            dispatch({ type: "page.set", page: { ...state.page, history: false, focus: "input" } });
          else dispatch({ type: "focus.toggle" });
        }
        dispatch({ type: "input.set", input: insertInput(state.input, character) });
      }
    },
    { isActive: !providerOpen },
  );

  const currentSessionId =
    state.page.kind === "conversation"
      ? state.page.sessionId
      : state.page.kind === "home"
        ? undefined
        : navigationPageFor(state.page).kind === "conversation"
          ? (navigationPageFor(state.page) as ConversationPage).sessionId
          : undefined;
  const currentSession = state.sessions.find((session) => session.id === currentSessionId);
  const currentProfileSession = state.sessions.find(
    (session) =>
      session.kind === "profile" &&
      session.profileId !== undefined &&
      session.profileId === currentSession?.profileId,
  );
  const currentProfileLabel =
    currentProfileSession?.title ??
    (currentSession?.profileId
      ? "已设置"
      : state.sessions.some((session) => session.profileId)
        ? "已设置"
        : "未设置");
  const showInput = state.page.kind === "conversation" || state.page.kind === "form";
  const helpText =
    state.page.kind === "message"
      ? "PageUp/Down 滚动 · Enter/← 返回"
      : state.page.kind === "home"
        ? state.page.focus === "input"
          ? "Enter 开始新任务 · Tab 任务捷径"
          : "↑↓ 选择 · Enter 打开 · Tab 切换 · Ctrl+X 删除"
        : state.page.kind === "conversation"
          ? compact
            ? "PageUp/Down 滚动 · Esc 返回"
            : "PageUp/PageDown 滚动 · Tab 切换焦点 · Esc 返回"
          : state.page.kind === "multi-select"
            ? "↑↓ 选择 · Space 勾选 · Enter/→ 确认 · ← 取消"
            : state.page.kind === "form"
              ? "↑↓ 切换字段 · Enter 确认 · Esc 返回"
              : state.page.kind === "select" || state.page.kind === "confirm"
                ? "↑↓ 选择 · Enter/→ 确认 · ← 取消"
                : "Esc 返回";

  if (providerOpen && providers) {
    return (
      <ProviderWizard
        service={providers}
        {...(providerReason === undefined ? {} : { reason: providerReason })}
        {...(viewport === undefined ? {} : { viewport })}
        onClose={(saved) => {
          setProviderOpen(false);
          dispatch({
            type: "notice.set",
            notice: {
              tone: saved ? "success" : "info",
              text: saved
                ? "配置已保存并启用；请确认输入后按 Enter 继续原操作。"
                : "已取消配置，仍可使用本地会话、帮助和导出。",
            },
          });
        }}
      />
    );
  }
  return (
    <Box flexDirection="column" width={columns} height={rows} paddingX={compact ? 0 : 1}>
      {rows < 16 ? (
        <Box flexDirection="column" flexShrink={0}>
          <Text bold color="cyan">
            daijob
          </Text>
          <Text dimColor wrap="truncate-end">
            资料：{currentProfileLabel} · 模型：{providers?.isConfigured ? "已设置" : "未设置"}
          </Text>
        </Box>
      ) : (
        <Box
          flexShrink={0}
          justifyContent="space-between"
          flexDirection={compact ? "column" : "row"}
        >
          <Text bold color="cyan">
            daijob
          </Text>
          <Box flexDirection={compact ? "column" : "row"} gap={compact ? 0 : 2}>
            <Text dimColor wrap="truncate-end">
              我的资料：{currentProfileLabel}
            </Text>
            <Text dimColor wrap="truncate-end">
              {currentSession
                ? `当前：${displayTitle(currentSession.title)}`
                : `模型配置：${providers?.isConfigured ? "已设置" : "未设置"}`}
            </Text>
          </Box>
        </Box>
      )}
      {rows >= 16 ? (
        <Box height={1} flexShrink={0}>
          <Text> </Text>
        </Box>
      ) : null}

      {state.page.kind === "home" && !state.page.history ? (
        <Box flexDirection="column" flexShrink={0}>
          <Text bold>今天想准备什么？</Text>
          <InputField
            editor={state.input}
            active={inputActive}
            disabled={state.isRunning}
            width={columns}
            height={maximumInputRows}
            label="新任务输入框"
            placeholder="描述需求，或粘贴 JD…"
          />
        </Box>
      ) : null}
      <Box
        flexDirection="column"
        flexGrow={state.page.kind === "home" ? 0 : 1}
        flexShrink={1}
        minHeight={0}
        overflow="hidden"
      >
        {state.page.kind === "home" ? (
          <HomeView
            sessions={state.sessions}
            selectedIndex={state.page.selectedIndex}
            focus={state.page.focus}
            history={state.page.history ?? false}
            availableRows={Math.max(
              3,
              rows -
                (rows < 16 ? 2 : compact ? 4 : 2) -
                (state.page.history ? 0 : inputRows + 3) -
                2,
            )}
          />
        ) : state.page.kind === "conversation" ? (
          <ConversationView
            session={currentSession}
            lines={createConversationLines(
              state.transcripts[state.page.sessionId] ?? [],
              Math.max(1, columns - (compact ? 0 : 2)),
            )}
            scrollOffset={state.page.scrollOffset}
            visibleLineCount={visibleLineCount}
          />
        ) : state.page.kind === "message" ? (
          <Box flexDirection="column" flexGrow={1} minHeight={0} overflow="hidden">
            {messageLines
              .slice(state.page.scrollOffset, state.page.scrollOffset + messagePageRows)
              .map((line, index) => (
                <Text key={index}>{line || " "}</Text>
              ))}
          </Box>
        ) : (
          <OverlayView page={state.page} />
        )}
      </Box>

      <Box flexDirection="column" flexShrink={0}>
        <Box flexDirection="column" maxHeight={compact ? 2 : 3} overflow="hidden">
          <Notice notice={state.notice} />
        </Box>
        {showInput ? (
          <InputField
            editor={state.input}
            active={inputActive}
            disabled={state.isRunning}
            width={columns}
            height={maximumInputRows}
            label={
              state.page.kind === "form"
                ? `${state.page.interaction.fields[state.page.selectedIndex]?.label ?? "表单"}输入框`
                : "消息输入框"
            }
          />
        ) : null}
        <Text dimColor wrap="truncate-end">
          {helpText}
        </Text>
        <Text dimColor wrap="truncate-end">
          {state.isRunning
            ? "Esc / Ctrl+C 取消请求"
            : lastModelError
              ? "Ctrl+P 模型配置 · Ctrl+D 技术详情 · Ctrl+C 退出"
              : "Ctrl+C 退出"}
        </Text>
      </Box>
    </Box>
  );
}
