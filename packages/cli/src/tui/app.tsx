import {
  Box,
  measureElement,
  Text,
  useApp,
  useCursor,
  useInput,
  useIsScreenReaderEnabled,
  usePaste,
  useWindowSize,
  type DOMElement,
} from "ink";
import type { AgentToolExecutionResult } from "@daijob/agent";
import { useEffect, useReducer, useRef } from "react";
import {
  pendingInteractionSchema,
  sessionRecordSchema,
  type SessionRecord,
} from "../domain/index.js";
import type { SessionConversation } from "../sessions/index.js";
import type {
  ExecuteCommandInput,
  ExecuteSlashCommandInput,
  ResolveToolInteractionRequest,
  ToolExecutionResult,
} from "../tools/index.js";
import {
  createInputEditor,
  getCursorLayout,
  inputValue,
  insertInput,
  moveInputCursor,
  moveInputCursorTo,
  removeInputBackward,
  removeInputForward,
  splitInputAtCursor,
  type InputEditorState,
} from "./input-editor.js";
import { createConversationLines, type ConversationLine } from "./conversation-layout.js";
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
  initialSessions: SessionRecord[];
  initialSessionId: string;
  getConversation(this: void, sessionId: string): SessionConversation;
  executeCommand(this: void, input: ExecuteCommandInput): Promise<ToolExecutionResult>;
  executeSlashCommand(this: void, input: ExecuteSlashCommandInput): Promise<ToolExecutionResult>;
  resolveInteraction(this: void, input: ResolveInteractionInput): Promise<ToolExecutionResult>;
  onExit?(this: void): void;
  guardWindowMs?: number;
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

interface InputFieldProps {
  editor: InputEditorState;
  active: boolean;
  disabled: boolean;
  width: number;
  label?: string;
  height?: number;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function getConversationErrorMessage(error: unknown): string {
  return [
    getErrorMessage(error),
    "请检查模型服务地址、鉴权和网络连接后重试；也可输入 /help 查看可用操作。",
  ].join("\n");
}

function inputWindow(editor: InputEditorState, width: number, height: number): InputEditorState {
  const capacity = Math.max(1, width * height);
  let start = Math.max(0, editor.cursor - capacity + 1);
  let lineBreaks = 0;
  for (let index = editor.cursor - 1; index >= start; index -= 1) {
    if (editor.graphemes[index] === "\n" && ++lineBreaks >= height) {
      start = index + 1;
      break;
    }
  }
  const end = Math.min(editor.graphemes.length, Math.max(editor.cursor + 1, start + capacity));
  return {
    graphemes: editor.graphemes.slice(start, end),
    cursor: editor.cursor - start,
  };
}

function InputField({
  editor,
  active,
  disabled,
  width,
  label = "消息输入框",
  height,
}: InputFieldProps) {
  const inputBox = useRef<DOMElement | null>(null);
  const { setCursorPosition } = useCursor();
  const value = inputValue(editor);
  const visibleEditor = height ? inputWindow(editor, Math.max(1, width - 2), height) : editor;
  const { before, cursorCharacter, after } = splitInputAtCursor(visibleEditor);

  useEffect(() => {
    if (!active || disabled || !inputBox.current) {
      setCursorPosition(undefined);
      return;
    }

    const metrics = measureElement(inputBox.current);
    const cursor = getCursorLayout(visibleEditor, Math.max(1, metrics.width), 2);
    setCursorPosition({ x: metrics.x + cursor.column, y: metrics.y + cursor.row });

    return () => setCursorPosition(undefined);
  }, [active, disabled, editor, height, setCursorPosition, width]);

  return (
    <Box
      ref={inputBox}
      width="100%"
      minHeight={1}
      {...(height === undefined ? {} : { height, overflow: "hidden" as const })}
      aria-role="textbox"
      aria-label={label}
      aria-state={{ disabled, multiline: true }}
    >
      <Text {...(active ? { color: "cyan" as const } : {})}>› </Text>
      {active && !disabled ? (
        <Text>
          {before}
          <Text inverse>{cursorCharacter}</Text>
          {after}
        </Text>
      ) : value ? (
        <Text>{value}</Text>
      ) : (
        <Text dimColor>输入消息…</Text>
      )}
    </Box>
  );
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

function sessionKindLabel(kind: SessionRecord["kind"]): string {
  if (kind === "profile") {
    return "个人信息";
  }

  if (kind === "job") {
    return "Job";
  }

  return "Agent";
}

interface HomeViewProps {
  sessions: SessionRecord[];
  selectedIndex: number;
  sessionsFocused: boolean;
  screenReader: boolean;
}

function HomeView({ sessions, selectedIndex, sessionsFocused, screenReader }: HomeViewProps) {
  return (
    <Box flexDirection="column" flexGrow={1} overflow="hidden">
      <Text bold>会话</Text>
      <Text dimColor>选择已有会话继续，或在底部直接输入。</Text>
      <Text> </Text>
      {sessions.length === 0 ? (
        <Text color="yellow">暂无会话。后续可通过 /agent 或 /job 创建。</Text>
      ) : (
        <Box
          flexDirection="column"
          aria-role="list"
          aria-label={`会话列表，当前选择：${sessions[selectedIndex]?.title ?? "无"}`}
        >
          {sessions.map((session, index) => {
            const selected = sessionsFocused && index === selectedIndex;
            return (
              <Box
                key={session.id}
                aria-role="listitem"
                aria-label={`${sessionKindLabel(session.kind)}：${session.title}`}
                aria-state={{ selected }}
              >
                <Text
                  {...(selected ? { color: "cyan" as const } : {})}
                  bold={selected}
                  wrap="truncate-end"
                >
                  {screenReader ? `${selected ? "已选择" : "未选择"} ` : selected ? "› " : "  "}[
                  {sessionKindLabel(session.kind)}] {session.title}
                </Text>
              </Box>
            );
          })}
        </Box>
      )}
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
      <Text bold>{session?.title ?? "会话"}</Text>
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
  initialSessions,
  initialSessionId,
  getConversation,
  executeCommand,
  executeSlashCommand,
  resolveInteraction,
  onExit,
  guardWindowMs = 2000,
  viewport,
}: AppProps) {
  const { exit } = useApp();
  const windowSize = useWindowSize();
  const screenReader = useIsScreenReaderEnabled();
  const columns = Math.max(20, viewport?.columns ?? windowSize.columns ?? 80);
  const rows = Math.max(10, viewport?.rows ?? windowSize.rows ?? 24);
  const compact = columns < 60;
  const visibleLineCount = Math.max(2, rows - 8);
  const [state, dispatch] = useReducer(
    appReducer,
    createInitialAppState(initialSessions, initialSessionId),
  );
  const activeRequest = useRef<AbortController | undefined>(undefined);
  const pendingAgentInteraction = useRef<PendingAgentInteraction | undefined>(undefined);
  const nextTurnId = useRef(0);
  const inputActive =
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

  useEffect(() => {
    if (!state.guard) {
      return;
    }

    const guard = state.guard;
    const timeout = setTimeout(
      () => {
        dispatch({
          type: "guard.clear",
          action: guard.action,
          ...(guard.target === undefined ? {} : { target: guard.target }),
        });
      },
      Math.max(0, guard.expiresAt - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [state.guard]);

  const activeConversationTurns =
    state.page.kind === "conversation" ? (state.transcripts[state.page.sessionId] ?? []) : [];
  const activeConversationLines = createConversationLines(
    activeConversationTurns,
    Math.max(1, columns - (compact ? 0 : 2)),
  );
  const maximumScroll = Math.max(0, activeConversationLines.length - visibleLineCount);

  useEffect(() => {
    dispatch({ type: "scroll.clamp", maximum: maximumScroll });
  }, [maximumScroll, rows]);

  usePaste(
    (text) => {
      dispatch({ type: "input.set", input: insertInput(state.input, text) });
    },
    { isActive: inputActive },
  );

  function requestGuard(
    action: "back" | "delete" | "exit",
    target: string | undefined,
    text: string,
    onConfirmed: () => void,
  ) {
    const now = Date.now();

    if (
      state.guard?.action === action &&
      state.guard.target === target &&
      state.guard.expiresAt >= now
    ) {
      dispatch({ type: "guard.clear" });
      onConfirmed();
      return;
    }

    dispatch({
      type: "guard.arm",
      guard: { action, target, expiresAt: now + guardWindowMs },
      notice: { tone: "warning", text },
    });
  }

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
        return;
      }

      if (completedText !== undefined) {
        dispatch({ type: "message.completed", sessionId, turnId, text: completedText });
        if (completionNotice) {
          dispatch({ type: "notice.set", notice: completionNotice });
        }
      }
    } catch (error) {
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
    if (state.isRunning) {
      return;
    }

    const submittedInput = inputValue(state.input).trim();
    if (!submittedInput) {
      return;
    }

    const sessionId =
      state.page.kind === "conversation"
        ? state.page.sessionId
        : state.page.kind === "home"
          ? state.sessions[state.page.selectedIndex]?.id
          : undefined;
    const session = state.sessions.find((candidate) => candidate.id === sessionId);

    if (!sessionId || !session) {
      dispatch({
        type: "notice.set",
        notice: { tone: "error", text: "暂无可接收消息的会话。" },
      });
      return;
    }

    if (session.pendingInteraction) {
      openSession(sessionId);
      return;
    }

    if (submittedInput.startsWith("/")) {
      const returnPage = navigationPageFor(state.page);
      const controller = new AbortController();
      activeRequest.current = controller;
      dispatch({ type: "input.set", input: createInputEditor() });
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
      void executeSlashCommand({ command: submittedInput, sessionId, signal: controller.signal })
        .then((result) => applyToolResult(result, returnPage, sessionId))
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
      state.page.kind === "error"
    ) {
      dispatch({ type: "page.set", page: state.page.returnPage });
      return;
    }

    onExit?.();
    exit();
  }

  function abortActiveRequest() {
    activeRequest.current?.abort();
    pendingAgentInteraction.current?.reject(
      activeRequest.current?.signal.reason ?? new Error("请求已取消。"),
    );
    pendingAgentInteraction.current = undefined;
  }

  function handleEscape() {
    const target =
      state.page.kind === "conversation"
        ? state.page.sessionId
        : state.page.kind === "home"
          ? "home"
          : "interaction" in state.page
            ? state.page.interaction.id
            : state.page.kind;
    requestGuard(
      state.page.kind === "home" ? "exit" : "back",
      target,
      state.page.kind === "home" ? "再次按 Esc 退出 daijob。" : "再次按 Esc 返回上一级。",
      () => {
        abortActiveRequest();
        returnFromPage();
      },
    );
  }

  function handleExit() {
    requestGuard("exit", undefined, "再次按 Ctrl+C 退出 daijob。", () => {
      abortActiveRequest();
      onExit?.();
      exit();
    });
  }

  function handleDelete() {
    if (state.page.kind === "confirm") {
      if (state.page.interaction.title !== "删除会话") {
        return;
      }
      requestGuard("delete", state.page.sessionId, "再次按 Ctrl+X 确认删除该会话。", () =>
        resolveCurrentInteraction(true),
      );
      return;
    }

    if (state.page.kind !== "home" || state.page.focus !== "sessions" || state.isRunning) {
      return;
    }
    const session = state.sessions[state.page.selectedIndex];
    if (!session) {
      return;
    }

    if (state.guard?.action === "delete" && state.guard.target === session.id) {
      return;
    }

    const returnPage = state.page as NavigationPage;
    dispatch({
      type: "guard.arm",
      guard: {
        action: "delete",
        target: session.id,
        expiresAt: Date.now() + guardWindowMs,
      },
      notice: { tone: "warning", text: `再次按 Ctrl+X 删除会话「${session.title}」。` },
    });
    void executeCommand({
      entryPoint: "tui",
      sessionId: session.id,
      toolId: "session.delete",
      input: { sessionId: session.id },
    })
      .then((result) => applyToolResult(result, returnPage, session.id))
      .catch((error: unknown) => showToolError(error, returnPage));
  }

  function showToolError(error: unknown, returnPage: NavigationPage) {
    dispatch({
      type: "page.set",
      page: {
        kind: "error",
        message: getErrorMessage(error),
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

    const message =
      result.status === "unavailable"
        ? [result.reason, result.suggestion].filter(Boolean).join("\n")
        : result.message;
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
    void resolveInteraction({
      sessionId: page.sessionId,
      interactionId: page.interaction.id,
      value,
    })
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

  useInput((character, key) => {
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
          input: key.backspace ? removeInputBackward(state.input) : removeInputForward(state.input),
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

    if (state.page.kind === "home" && (key.upArrow || key.downArrow)) {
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
        const session = state.sessions[state.page.selectedIndex];
        if (session) {
          openSession(session.id);
        }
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
      if (state.page.kind === "home" && state.page.focus === "sessions") {
        const session = state.sessions[state.page.selectedIndex];
        if (session) {
          openSession(session.id);
        }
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
          input: key.backspace ? removeInputBackward(state.input) : removeInputForward(state.input),
        });
      }
      return;
    }

    if (character && !key.ctrl && !key.meta) {
      if (
        (state.page.kind === "home" && state.page.focus === "sessions") ||
        (state.page.kind === "conversation" && state.page.focus === "transcript")
      ) {
        dispatch({ type: "focus.toggle" });
      }
      dispatch({ type: "input.set", input: insertInput(state.input, character) });
    }
  });

  const currentSessionId =
    state.page.kind === "conversation"
      ? state.page.sessionId
      : state.page.kind === "home"
        ? state.sessions[state.page.selectedIndex]?.id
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
    currentProfileSession?.title ?? currentSession?.profileId ?? "未选择 Profile";
  const showInput =
    state.page.kind === "home" || state.page.kind === "conversation" || state.page.kind === "form";
  const helpText =
    state.page.kind === "home"
      ? compact
        ? "↑↓ 选择 · Enter 打开 · Tab 输入"
        : "↑↓ 选择 · Enter/→ 打开 · Tab 切换焦点 · Ctrl+X 删除"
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

  return (
    <Box flexDirection="column" width={columns} height={rows} paddingX={compact ? 0 : 1}>
      <Box justifyContent="space-between" flexDirection={compact ? "column" : "row"}>
        <Text bold color="cyan">
          daijob
        </Text>
        <Box flexDirection={compact ? "column" : "row"} gap={compact ? 0 : 2}>
          <Text dimColor wrap="truncate-end">
            Profile：{currentProfileLabel}
          </Text>
          <Text dimColor wrap="truncate-end">
            {currentSession ? `当前：${currentSession.title}` : "未选择会话"}
          </Text>
        </Box>
      </Box>
      <Text> </Text>

      {state.page.kind === "home" ? (
        <HomeView
          sessions={state.sessions}
          selectedIndex={state.page.selectedIndex}
          sessionsFocused={state.page.focus === "sessions"}
          screenReader={screenReader}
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
      ) : (
        <OverlayView page={state.page} />
      )}

      <Notice notice={state.notice} />
      {showInput ? (
        <InputField
          editor={state.input}
          active={inputActive}
          disabled={state.isRunning}
          width={columns}
          {...(state.page.kind === "form" ? { height: compact ? 3 : 5 } : {})}
          label={
            state.page.kind === "form"
              ? `${state.page.interaction.fields[state.page.selectedIndex]?.label ?? "表单"}输入框`
              : "消息输入框"
          }
        />
      ) : null}
      <Text dimColor>{helpText}</Text>
      <Text dimColor>Ctrl+C 两次退出</Text>
    </Box>
  );
}
