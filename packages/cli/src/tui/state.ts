import type {
  ConfirmInteraction,
  FormInteraction,
  MultiSelectInteraction,
  PendingInteraction,
  SelectInteraction,
  SessionRecord,
  TurnRecord,
} from "../domain/index.js";
import { createInputEditor, type InputEditorState } from "./input-editor.js";

export interface ConversationTurn {
  id: string;
  input: string;
  response: string;
  status: "running" | "completed" | "cancelled" | "interrupted" | "error";
  error?: string;
}

export interface HomePage {
  kind: "home";
  focus: "sessions" | "input" | "tasks";
  history?: boolean;
  selectedIndex: number;
}

export interface ConversationPage {
  kind: "conversation";
  sessionId: string;
  focus: "transcript" | "input";
  scrollOffset: number;
}

export type NavigationPage = HomePage | ConversationPage;

export interface ConfirmPage {
  kind: "confirm";
  sessionId: string;
  interaction: ConfirmInteraction;
  selected: "confirm" | "cancel";
  returnPage: NavigationPage;
}

export interface SelectPage {
  kind: "select";
  sessionId: string;
  interaction: SelectInteraction;
  selectedIndex: number;
  returnPage: NavigationPage;
}

export interface MultiSelectPage {
  kind: "multi-select";
  sessionId: string;
  interaction: MultiSelectInteraction;
  selectedIndex: number;
  selectedIds: string[];
  returnPage: NavigationPage;
}

export interface FormPage {
  kind: "form";
  sessionId: string;
  interaction: FormInteraction;
  selectedIndex: number;
  values: Record<string, string>;
  returnPage: NavigationPage;
}

export interface LoadingPage {
  kind: "loading";
  message: string;
  returnPage: NavigationPage;
}

export interface ErrorPage {
  kind: "error";
  message: string;
  returnPage: NavigationPage;
}

export interface MessagePage {
  kind: "message";
  message: string;
  scrollOffset: number;
  returnPage: NavigationPage;
}

export type PageState =
  | NavigationPage
  | ConfirmPage
  | SelectPage
  | MultiSelectPage
  | FormPage
  | LoadingPage
  | MessagePage
  | ErrorPage;

export interface NoticeState {
  tone: "info" | "success" | "warning" | "error";
  text: string;
}

export interface AppState {
  sessions: SessionRecord[];
  transcripts: Record<string, ConversationTurn[]>;
  page: PageState;
  input: InputEditorState;
  isRunning: boolean;
  drafts: Record<string, InputEditorState>;
  notice: NoticeState | undefined;
}

export type AppAction =
  | { type: "home.move"; delta: -1 | 1 }
  | { type: "focus.toggle" }
  | { type: "conversation.open"; sessionId: string }
  | { type: "home.open" }
  | { type: "draft.clear"; page: NavigationPage }
  | { type: "page.set"; page: PageState }
  | { type: "overlay.move"; delta: -1 | 1 }
  | { type: "form.move"; delta: -1 | 1 }
  | { type: "multi-select.toggle" }
  | { type: "input.set"; input: InputEditorState }
  | { type: "message.started"; sessionId: string; turn: ConversationTurn }
  | { type: "message.delta"; sessionId: string; turnId: string; text: string }
  | { type: "message.completed"; sessionId: string; turnId: string; text: string }
  | {
      type: "message.failed";
      sessionId: string;
      turnId: string;
      status: "cancelled" | "error";
      error?: string;
    }
  | { type: "scroll.by"; delta: number; maximum: number }
  | { type: "scroll.clamp"; maximum: number }
  | { type: "session.deleted"; sessionId: string }
  | { type: "sessions.replaced"; sessions: SessionRecord[] }
  | { type: "session.added"; session: SessionRecord }
  | { type: "session.registered"; session: SessionRecord }
  | {
      type: "interaction.requested";
      sessionId: string;
      interaction: PendingInteraction;
      returnPage: NavigationPage;
    }
  | { type: "interaction.resolved"; sessionId: string; interactionId: string }
  | { type: "notice.set"; notice: NoticeState | undefined };

function toConversationStatus(turn: TurnRecord): ConversationTurn["status"] {
  return turn.status === "failed" ? "error" : turn.status;
}

export function sessionToConversationTurns(session: SessionRecord): ConversationTurn[] {
  const conversationTurns: ConversationTurn[] = [];
  let pendingUserTurn: TurnRecord | undefined;

  for (const turn of session.turns) {
    if (turn.role === "user") {
      pendingUserTurn = turn;
      continue;
    }

    if (turn.role !== "assistant" || !pendingUserTurn) {
      if (turn.role === "assistant" && !pendingUserTurn) {
        conversationTurns.push({
          id: turn.id,
          input: "",
          response: turn.content,
          status: toConversationStatus(turn),
          ...(turn.error === undefined ? {} : { error: turn.error }),
        });
      }
      continue;
    }

    conversationTurns.push({
      id: `${pendingUserTurn.id}:${turn.id}`,
      input: pendingUserTurn.content,
      response: turn.content,
      status: toConversationStatus(turn),
      ...(turn.error === undefined ? {} : { error: turn.error }),
    });
    pendingUserTurn = undefined;
  }

  if (pendingUserTurn) {
    conversationTurns.push({
      id: pendingUserTurn.id,
      input: pendingUserTurn.content,
      response: "",
      status: "interrupted",
    });
  }

  return conversationTurns;
}

export function createInitialAppState(
  sessions: SessionRecord[],
  initialSessionId: string | undefined,
): AppState {
  const selectedIndex = Math.max(
    0,
    sessions.findIndex((session) => session.id === initialSessionId),
  );

  return {
    sessions,
    transcripts: Object.fromEntries(
      sessions.map((session) => [session.id, sessionToConversationTurns(session)]),
    ),
    page: {
      kind: "home",
      focus: "input",
      selectedIndex,
    },
    input: createInputEditor(),
    isRunning: false,
    drafts: {},
    notice: undefined,
  };
}

export function interactionToPage(
  sessionId: string,
  interaction: PendingInteraction,
  returnPage: NavigationPage,
): PageState {
  if (interaction.kind === "confirm") {
    return {
      kind: "confirm",
      sessionId,
      interaction,
      selected: interaction.title === "删除会话" ? "cancel" : "confirm",
      returnPage,
    };
  }

  if (interaction.kind === "select") {
    const initialIndex = interaction.initialOptionId
      ? interaction.options.findIndex((option) => option.id === interaction.initialOptionId)
      : 0;
    return {
      kind: "select",
      sessionId,
      interaction,
      selectedIndex: Math.max(0, initialIndex),
      returnPage,
    };
  }

  if (interaction.kind === "multi-select") {
    return {
      kind: "multi-select",
      sessionId,
      interaction,
      selectedIndex: 0,
      selectedIds: interaction.initialOptionIds,
      returnPage,
    };
  }

  return {
    kind: "form",
    sessionId,
    interaction,
    selectedIndex: 0,
    values: Object.fromEntries(
      interaction.fields.map((field) => [field.id, field.initialValue ?? ""]),
    ),
    returnPage,
  };
}

function editorForPage(page: PageState): InputEditorState {
  if (page.kind !== "form") {
    return createInputEditor();
  }

  const field = page.interaction.fields[page.selectedIndex];
  return createInputEditor(field ? (page.values[field.id] ?? "") : "");
}

function moveIndex(current: number, delta: number, length: number): number {
  if (length <= 0) {
    return 0;
  }

  return Math.min(length - 1, Math.max(0, current + delta));
}

function updateTurn(
  state: AppState,
  sessionId: string,
  turnId: string,
  update: (turn: ConversationTurn) => ConversationTurn,
): Record<string, ConversationTurn[]> {
  return {
    ...state.transcripts,
    [sessionId]: (state.transcripts[sessionId] ?? []).map((turn) =>
      turn.id === turnId ? update(turn) : turn,
    ),
  };
}

function reduceState(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "draft.clear":
      return state;
    case "home.move": {
      if (state.page.kind !== "home" || state.page.focus === "input") return state;
      const length =
        state.page.focus === "tasks"
          ? 4
          : state.page.history
            ? state.sessions.length
            : Math.min(3, state.sessions.length) + 1;
      return {
        ...state,
        page: {
          ...state.page,
          selectedIndex: moveIndex(state.page.selectedIndex, action.delta, length),
        },
      };
    }

    case "focus.toggle": {
      if (state.page.kind === "home") {
        return {
          ...state,
          page: {
            ...state.page,
            focus: state.page.history
              ? "sessions"
              : state.page.focus === "input"
                ? "tasks"
                : state.page.focus === "tasks"
                  ? "sessions"
                  : "input",
            selectedIndex: 0,
          },
        };
      }

      if (state.page.kind === "conversation") {
        return {
          ...state,
          page: {
            ...state.page,
            focus: state.page.focus === "input" ? "transcript" : "input",
          },
        };
      }

      return state;
    }

    case "conversation.open":
      return {
        ...state,
        page: {
          kind: "conversation",
          sessionId: action.sessionId,
          focus: "input",
          scrollOffset: 0,
        },
        notice: undefined,
      };

    case "home.open": {
      const selectedIndex = Math.max(
        0,
        state.sessions.findIndex(
          (session) => state.page.kind === "conversation" && session.id === state.page.sessionId,
        ),
      );
      return {
        ...state,
        page: {
          kind: "home",
          focus: "input",
          selectedIndex,
        },
        notice: undefined,
      };
    }

    case "page.set":
      return {
        ...state,
        page: action.page,
        input: editorForPage(action.page),
        notice: undefined,
      };

    case "overlay.move": {
      if (state.page.kind === "confirm") {
        return {
          ...state,
          page: {
            ...state.page,
            selected: state.page.selected === "confirm" ? "cancel" : "confirm",
          },
        };
      }

      if (state.page.kind === "select" || state.page.kind === "multi-select") {
        return {
          ...state,
          page: {
            ...state.page,
            selectedIndex: moveIndex(
              state.page.selectedIndex,
              action.delta,
              state.page.interaction.options.length,
            ),
          },
        };
      }

      return state;
    }

    case "multi-select.toggle": {
      if (state.page.kind !== "multi-select") {
        return state;
      }

      const option = state.page.interaction.options[state.page.selectedIndex];
      if (!option) {
        return state;
      }

      const selectedIds = state.page.selectedIds.includes(option.id)
        ? state.page.selectedIds.filter((id) => id !== option.id)
        : [...state.page.selectedIds, option.id];
      return { ...state, page: { ...state.page, selectedIds } };
    }

    case "form.move": {
      if (state.page.kind !== "form") {
        return state;
      }

      const currentField = state.page.interaction.fields[state.page.selectedIndex];
      const selectedIndex = moveIndex(
        state.page.selectedIndex,
        action.delta,
        state.page.interaction.fields.length,
      );
      const values = currentField
        ? { ...state.page.values, [currentField.id]: state.input.graphemes.join("") }
        : state.page.values;
      const nextField = state.page.interaction.fields[selectedIndex];
      return {
        ...state,
        page: { ...state.page, selectedIndex, values },
        input: createInputEditor(nextField ? (values[nextField.id] ?? "") : ""),
        notice: undefined,
      };
    }

    case "input.set":
      return { ...state, input: action.input, notice: undefined };

    case "message.started":
      return {
        ...state,
        page: {
          kind: "conversation",
          sessionId: action.sessionId,
          focus: "input",
          scrollOffset: 0,
        },
        input: createInputEditor(),
        isRunning: true,
        transcripts: {
          ...state.transcripts,
          [action.sessionId]: [...(state.transcripts[action.sessionId] ?? []), action.turn],
        },
        notice: undefined,
      };

    case "message.delta":
      return {
        ...state,
        transcripts: updateTurn(state, action.sessionId, action.turnId, (turn) => ({
          ...turn,
          response: turn.response + action.text,
        })),
      };

    case "message.completed":
      return {
        ...state,
        isRunning: false,
        transcripts: updateTurn(state, action.sessionId, action.turnId, (turn) => ({
          ...turn,
          response: action.text,
          status: "completed",
        })),
        notice: { tone: "success", text: "回复已完成。" },
      };

    case "message.failed":
      return {
        ...state,
        isRunning: false,
        transcripts: updateTurn(state, action.sessionId, action.turnId, (turn) => ({
          ...turn,
          status: action.status,
          ...(action.error === undefined ? {} : { error: action.error }),
        })),
        notice:
          action.status === "cancelled"
            ? { tone: "warning", text: "请求已取消。" }
            : { tone: "error", text: `请求失败：${action.error ?? "未知错误"}` },
      };

    case "scroll.by": {
      if (state.page.kind !== "conversation" && state.page.kind !== "message") {
        return state;
      }

      return {
        ...state,
        page: {
          ...state.page,
          scrollOffset: Math.min(
            action.maximum,
            Math.max(0, state.page.scrollOffset + action.delta),
          ),
        },
      };
    }

    case "scroll.clamp":
      return (state.page.kind === "conversation" || state.page.kind === "message") &&
        state.page.scrollOffset > action.maximum
        ? {
            ...state,
            page: { ...state.page, scrollOffset: action.maximum },
          }
        : state;

    case "session.deleted": {
      const sessions = state.sessions.filter((session) => session.id !== action.sessionId);
      const transcripts = { ...state.transcripts };
      delete transcripts[action.sessionId];
      const selectedIndex =
        state.page.kind === "home"
          ? Math.min(state.page.selectedIndex, Math.max(0, sessions.length - 1))
          : 0;
      return {
        ...state,
        sessions,
        transcripts,
        page: {
          kind: "home",
          focus: "input",
          selectedIndex,
        },
        notice: { tone: "success", text: "会话已删除，已导出的文件保持不变。" },
      };
    }

    case "sessions.replaced": {
      const selectedSessionId =
        state.page.kind === "conversation"
          ? state.page.sessionId
          : state.page.kind === "home"
            ? state.sessions[state.page.selectedIndex]?.id
            : undefined;
      const selectedIndex = Math.max(
        0,
        action.sessions.findIndex((session) => session.id === selectedSessionId),
      );
      return {
        ...state,
        sessions: action.sessions,
        transcripts: Object.fromEntries(
          action.sessions.map((session) => [session.id, sessionToConversationTurns(session)]),
        ),
        page: {
          kind: "home",
          focus: "sessions",
          history: true,
          selectedIndex,
        },
        input: createInputEditor(),
        notice: { tone: "success", text: "会话列表已刷新。" },
      };
    }

    case "session.added": {
      const sessions = [
        action.session,
        ...state.sessions.filter((session) => session.id !== action.session.id),
      ];
      return {
        ...state,
        sessions,
        transcripts: {
          ...state.transcripts,
          [action.session.id]: sessionToConversationTurns(action.session),
        },
        page: {
          kind: "conversation",
          sessionId: action.session.id,
          focus: "input",
          scrollOffset: 0,
        },
        input: createInputEditor(),
        notice: { tone: "success", text: `已创建会话：${action.session.title}` },
      };
    }

    case "session.registered": {
      return {
        ...state,
        sessions: [
          action.session,
          ...state.sessions.filter((session) => session.id !== action.session.id),
        ],
        transcripts: {
          ...state.transcripts,
          [action.session.id]:
            state.transcripts[action.session.id] ?? sessionToConversationTurns(action.session),
        },
      };
    }

    case "interaction.requested": {
      const sessions = state.sessions.map((session) =>
        session.id === action.sessionId
          ? { ...session, pendingInteraction: action.interaction }
          : session,
      );
      const page = interactionToPage(action.sessionId, action.interaction, action.returnPage);
      return {
        ...state,
        sessions,
        page,
        input: editorForPage(page),
        notice: state.notice,
      };
    }

    case "interaction.resolved": {
      const sessions = state.sessions.map((session) => {
        if (
          session.id !== action.sessionId ||
          session.pendingInteraction?.id !== action.interactionId
        ) {
          return session;
        }

        const { pendingInteraction: _pendingInteraction, ...resolvedSession } = session;
        return resolvedSession;
      });
      const returnPage =
        state.page.kind === "confirm" ||
        state.page.kind === "select" ||
        state.page.kind === "multi-select" ||
        state.page.kind === "form" ||
        state.page.kind === "loading" ||
        state.page.kind === "error"
          ? state.page.returnPage
          : state.page;
      return {
        ...state,
        sessions,
        page: returnPage,
        notice: { tone: "success", text: "选择已确认。" },
      };
    }

    case "notice.set":
      return { ...state, notice: action.notice };
  }
}

function pageKey(page: PageState): string {
  if (page.kind === "home") return page.history ? "history" : "home";
  if (page.kind === "conversation") return page.sessionId;
  if ("interaction" in page) return page.interaction.id;
  return page.kind;
}

export function appReducer(state: AppState, action: AppAction): AppState {
  if (action.type === "draft.clear") {
    const key = pageKey(action.page);
    const empty = createInputEditor();
    return {
      ...state,
      drafts: { ...state.drafts, [key]: empty },
      ...(pageKey(state.page) === key ? { input: empty } : {}),
    };
  }
  let next = reduceState(state, action);
  const before = pageKey(state.page);
  const after = pageKey(next.page);
  const drafts = { ...state.drafts };
  if (before !== after) {
    drafts[before] = state.input;
    if (next.page.kind === "home" || next.page.kind === "conversation")
      next = { ...next, input: drafts[after] ?? createInputEditor() };
  }
  if (action.type === "message.started") {
    drafts[before] = createInputEditor();
    drafts[after] = createInputEditor();
    next = { ...next, input: createInputEditor() };
  } else if (action.type === "input.set") drafts[after] = action.input;
  else if (action.type === "message.failed") {
    const turn = next.transcripts[action.sessionId]?.find(
      (candidate) => candidate.id === action.turnId,
    );
    if (turn) {
      drafts[action.sessionId] = createInputEditor(turn.input);
      if (after === action.sessionId) next = { ...next, input: drafts[action.sessionId]! };
    }
  }
  return { ...next, drafts };
}
