import type { AgentEvent, AgentRunOptions } from "@daijob/agent";
import { renderToString } from "ink";
import { render } from "ink-testing-library";
import { expect, test } from "vite-plus/test";
import type { PendingInteraction, SessionRecord, TurnRecord } from "../src/domain/index.js";
import type { SessionConversation } from "../src/sessions/index.js";
import type {
  ExecuteCommandInput,
  ExecuteSlashCommandInput,
  ToolExecutionResult,
} from "../src/tools/index.js";
import { ModelRequestError } from "../src/providers/model-errors.js";
import { App, type AppProps, type ResolveInteractionInput } from "../src/tui/app.js";

const timestamp = "2026-09-02T00:00:00.000Z";
const keys = {
  up: "\u001B[A",
  down: "\u001B[B",
  right: "\u001B[C",
  left: "\u001B[D",
  pageUp: "\u001B[5~",
  pageDown: "\u001B[6~",
  escape: "\u001B",
  enter: "\r",
  tab: "\t",
  backspace: "\u007F",
  ctrlC: "\u0003",
  ctrlX: "\u0018",
} as const;

function createSession(
  id: string,
  title: string,
  options: {
    turns?: TurnRecord[];
    pendingInteraction?: PendingInteraction;
  } = {},
): SessionRecord {
  return {
    id,
    kind: "agent",
    title,
    createdAt: timestamp,
    updatedAt: timestamp,
    turns: options.turns ?? [],
    contents: [],
    toolInvocations: [],
    ...(options.pendingInteraction === undefined
      ? {}
      : { pendingInteraction: options.pendingInteraction }),
  };
}

function createImmediateConversation(
  sessionId: string,
  calls: string[],
  answer = "已完成",
): SessionConversation {
  return {
    sessionId,
    async *run(input): AsyncIterable<AgentEvent> {
      calls.push(input);
      yield { type: "message.delta", text: answer };
      yield { type: "message.completed", text: answer };
    },
  };
}

interface RenderAppOptions {
  sessions?: SessionRecord[];
  initialSessionId?: string;
  conversations?: Map<string, SessionConversation>;
  onDelete?: (sessionId: string) => Promise<void>;
  onResolve?: (
    input: ResolveInteractionInput,
  ) => Promise<ToolExecutionResult | void> | ToolExecutionResult | void;
  onExecute?: (input: ExecuteCommandInput) => Promise<ToolExecutionResult>;
  onSlash?: (input: ExecuteSlashCommandInput) => Promise<ToolExecutionResult>;
  onExit?: () => void;
  viewport?: AppProps["viewport"];
}

function renderApp({
  sessions = [createSession("session-1", "First")],
  initialSessionId = sessions[0]?.id ?? "session-1",
  conversations = new Map(),
  onDelete = async () => {},
  onResolve,
  onExecute,
  onSlash,
  onExit,
  viewport,
}: RenderAppOptions = {}) {
  const calls: string[] = [];
  let pendingDeleteTarget: string | undefined;
  const completedMessage = (toolCallId: string): ToolExecutionResult => ({
    status: "completed",
    toolCallId,
    output: {},
    presentation: { kind: "message", message: "命令已完成。" },
    reused: false,
  });
  const props: AppProps = {
    initialSessions: sessions,
    initialSessionId,
    async createConversation(title = "自由对话", introduction) {
      return createSession(
        `new-${calls.length}`,
        title,
        introduction
          ? {
              turns: [
                {
                  id: "intro",
                  role: "assistant",
                  status: "completed",
                  content: introduction,
                  createdAt: timestamp,
                },
              ],
            }
          : {},
      );
    },
    getConversation(sessionId) {
      return conversations.get(sessionId) ?? createImmediateConversation(sessionId, calls);
    },
    async executeCommand(input) {
      if (onExecute) {
        return onExecute(input);
      }

      if (input.toolId === "session.delete") {
        pendingDeleteTarget = (input.input as { sessionId?: string }).sessionId;
        return {
          status: "interaction-required",
          toolCallId: input.toolCallId ?? "delete-call",
          interaction: {
            id: "delete-confirm",
            toolCallId: input.toolCallId ?? "delete-call",
            kind: "confirm",
            title: "删除会话",
            message: "确认删除该会话吗？",
            createdAt: timestamp,
          },
          reused: false,
        };
      }

      return completedMessage(input.toolCallId ?? "tool-call");
    },
    executeSlashCommand(input) {
      return onSlash?.(input) ?? Promise.resolve(completedMessage("slash-call"));
    },
    async resolveInteraction(input) {
      const customResult = await onResolve?.(input);
      if (customResult) {
        return customResult;
      }
      if (pendingDeleteTarget && input.value === true) {
        const sessionId = pendingDeleteTarget;
        pendingDeleteTarget = undefined;
        await onDelete(sessionId);
        return {
          status: "completed",
          toolCallId: "delete-call",
          output: { sessionId },
          presentation: {
            kind: "session-deleted",
            message: "会话已删除，已导出的文件保持不变。",
            sessionId,
          },
          reused: false,
        };
      }

      if (pendingDeleteTarget && input.value === false) {
        pendingDeleteTarget = undefined;
        return {
          status: "rejected",
          toolCallId: "delete-call",
          message: "已拒绝执行。",
          reused: false,
        };
      }
      return completedMessage("interaction-call");
    },
    ...(onExit === undefined ? {} : { onExit }),
    ...(viewport === undefined ? {} : { viewport }),
  };
  return { view: render(<App {...props} />), calls, props };
}

function frame(view: ReturnType<typeof render>): string {
  return view.lastFrame() ?? "";
}

async function waitFor(assertion: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (assertion()) {
      return;
    }

    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  throw new Error("Timed out waiting for the Ink frame to update.");
}

async function writeAndWait(
  view: ReturnType<typeof render>,
  input: string,
  assertion: () => boolean,
): Promise<void> {
  // Existing-record tests explicitly navigate from the new input-first home.
  if (
    input === keys.enter &&
    frame(view).includes("今天想准备什么？") &&
    frame(view).includes("描述需求，或粘贴 JD…") &&
    frame(view).includes("Enter 开始新任务 · Tab 任务捷径")
  ) {
    view.stdin.write(keys.tab);
    await waitFor(() => frame(view).includes("› 分析职位"));
    view.stdin.write(keys.tab);
    await waitFor(() => !frame(view).includes("› 分析职位"));
  }
  const previousFrameCount = view.frames.length;
  view.stdin.write(input);
  await waitFor(() => view.frames.length > previousFrameCount && assertion());
}

function dispose(view: ReturnType<typeof render>): void {
  view.unmount();
  view.cleanup();
}

test("selects sessions, opens a conversation, and returns with left from transcript focus", async () => {
  const first = createSession("session-1", "First");
  const second = createSession("session-2", "Second");
  const { view } = renderApp({ sessions: [first, second], initialSessionId: first.id });

  try {
    view.stdin.write(keys.tab);
    await waitFor(() => frame(view).includes("› 分析职位"));
    view.stdin.write(keys.tab);
    await waitFor(() => frame(view).includes("› First"));
    await writeAndWait(view, keys.down, () => frame(view).includes("› Second"));
    await writeAndWait(view, keys.enter, () => frame(view).includes("当前：Second"));
    expect(frame(view)).toContain("还没有对话");
    await writeAndWait(view, keys.tab, () => frame(view).includes("PageUp/PageDown 滚动"));
    await writeAndWait(view, keys.left, () => frame(view).includes("今天想准备什么？"));
    expect(frame(view)).toContain("Second");
  } finally {
    dispose(view);
  }
});

test("edits and submits Chinese text with a joined Emoji cursor boundary", async () => {
  const { view, calls } = renderApp();

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "你👨‍💻好", () => frame(view).includes("👨‍💻"));
    await writeAndWait(view, keys.left, () => view.frames.length > 3);
    await writeAndWait(view, keys.backspace, () => !frame(view).includes("👨‍💻"));

    expect(frame(view)).toContain("你");
    expect(frame(view)).toContain("好");
    expect(frame(view)).not.toContain("👨‍💻");

    view.stdin.write(keys.enter);
    await waitFor(() => calls.length === 1 && frame(view).includes("已完成"));
    expect(calls).toEqual(["你好"]);
  } finally {
    dispose(view);
  }
});

test("accepts multiline bracketed paste as one input value", async () => {
  const { view, calls } = renderApp();

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "\u001B[200~第一行\n技术栈：TypeScript\u001B[201~", () =>
      frame(view).includes("技术栈：TypeScript"),
    );
    expect(frame(view)).toContain("第一行");
    expect(frame(view)).toContain("技术栈：TypeScript");
    view.stdin.write(keys.enter);

    await waitFor(() => calls.length === 1);
    expect(calls).toEqual(["第一行\n技术栈：TypeScript"]);
  } finally {
    dispose(view);
  }
});

test("routes slash commands through the command callback instead of the Agent", async () => {
  const slashInputs: ExecuteSlashCommandInput[] = [];
  const first = createSession("session-1", "First");
  const second = createSession("session-2", "Second");
  const { view, calls } = renderApp({
    sessions: [first],
    async onSlash(input) {
      slashInputs.push(input);
      return {
        status: "completed",
        toolCallId: "slash-list",
        output: { sessions: [second, first] },
        presentation: {
          kind: "session-list",
          message: "2 sessions",
          sessions: [second, first],
        },
        reused: false,
      };
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/list", () => frame(view).includes("/list"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("历史记录") && frame(view).includes("Second"));

    expect(slashInputs).toEqual([
      expect.objectContaining({ command: "/list", sessionId: first.id }),
    ]);
    expect(slashInputs[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(calls).toEqual([]);
  } finally {
    dispose(view);
  }
});

test("completes slash commands with Tab without leaving the input", async () => {
  const { view } = renderApp();
  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/exp", () => frame(view).includes("/exp"));
    await writeAndWait(view, keys.tab, () => frame(view).includes("/export"));
    expect(frame(view)).toContain("›");
    expect(frame(view)).toContain("/export");
    expect(frame(view)).toContain("PageUp/PageDown 滚动");
  } finally {
    dispose(view);
  }
});

test.each(["slash", "delete", "resolve"] as const)(
  "contains synchronous %s callback errors and allows returning to the previous page",
  async (entry) => {
    const secret = "sk-synchronous-error-payload";
    const session = createSession(
      "session-1",
      "Callback errors",
      entry === "resolve"
        ? {
            pendingInteraction: {
              id: "confirmation-1",
              toolCallId: "call-1",
              kind: "confirm",
              title: "保存资料",
              message: "是否保存资料？",
              createdAt: timestamp,
            },
          }
        : {},
    );
    const { view, props } = renderApp({ sessions: [session] });
    const fail = () => {
      throw new Error(secret);
    };
    view.rerender(
      <App {...props} executeSlashCommand={fail} executeCommand={fail} resolveInteraction={fail} />,
    );
    try {
      await waitFor(() => frame(view).includes("Callback errors"));
      if (entry === "slash") {
        await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
        await writeAndWait(view, "/help", () => frame(view).includes("/help"));
        expect(() => view.stdin.write(keys.enter)).not.toThrow();
      } else if (entry === "delete") {
        await writeAndWait(view, keys.tab, () => frame(view).includes("› 分析职位"));
        await writeAndWait(view, keys.tab, () => frame(view).includes("› Callback errors"));
        expect(() => view.stdin.write(keys.ctrlX)).not.toThrow();
      } else {
        await writeAndWait(view, keys.enter, () => frame(view).includes("是否保存资料"));
        expect(() => view.stdin.write(keys.enter)).not.toThrow();
      }
      await waitFor(() => frame(view).includes("暂时无法完成操作"));
      expect(view.frames.join("\n")).not.toContain(secret);
      await writeAndWait(view, keys.left, () => !frame(view).includes("暂时无法完成操作"));
      expect(frame(view)).toContain("Callback errors");
    } finally {
      dispose(view);
    }
  },
);

test("shows the complete slash help text in the TUI", async () => {
  const helpMessage = [
    "当前上下文：",
    "Profile：档案甲 / CLI 工程师",
    "Job：招聘方 / 平台工程师",
    "",
    "可用命令：",
    "/help — 查看帮助",
    "/list — 返回会话列表",
    "/add [简历路径] — 导入个人信息",
    "/refresh — 刷新个人信息",
    "/job [JD] — 创建 Job",
    "/agent — 创建 Agent 会话",
    "/resume generate|edit — 生成或修改简历",
    "/export [文件名] — 导出内容",
    "/delete [会话 ID] — 删除会话",
    "",
    "快捷键：↑↓ 选择，Enter/→ 确认，← 返回，Space 多选，PageUp/PageDown 滚动。",
    "Esc、Ctrl+C、Ctrl+X 均需在两秒内按两次。",
  ].join("\n");
  const { view } = renderApp({
    viewport: { columns: 90, rows: 24 },
    onSlash: async () => ({
      status: "completed",
      toolCallId: "help-call",
      output: { message: helpMessage },
      presentation: { kind: "message", message: helpMessage },
      reused: false,
    }),
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/help", () => frame(view).includes("/help"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("当前上下文"));
    expect(frame(view)).toContain("/help — 查看帮助");
    expect(frame(view)).toContain("Esc、Ctrl+C、Ctrl+X 均需在两秒内按两次");
  } finally {
    dispose(view);
  }
});

test("long help is scrollable outside the bounded input footer and returns without losing the session", async () => {
  const message = [
    "help-start",
    ...Array.from({ length: 40 }, (_, index) => `command-${index}`),
    "help-end",
  ].join("\n");
  const { view } = renderApp({
    viewport: { columns: 50, rows: 20 },
    async onSlash() {
      return {
        status: "completed",
        toolCallId: "help-scroll",
        output: {},
        presentation: { kind: "message", message },
        reused: false,
      };
    },
  });
  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/help", () => frame(view).includes("/help"));
    await writeAndWait(view, keys.enter, () => frame(view).includes("help-start"));
    for (let page = 0; page < 5 && !frame(view).includes("help-end"); page += 1) {
      const previous = frame(view);
      await writeAndWait(view, keys.pageDown, () => frame(view) !== previous);
    }
    expect(frame(view)).toContain("help-end");
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    expect(frame(view)).toContain("╭");
    expect(frame(view)).toContain("╰");
  } finally {
    dispose(view);
  }
});

test("uses Space and Enter to export selected current-session content", async () => {
  const resolved: ResolveInteractionInput[] = [];
  const { view, calls } = renderApp({
    async onSlash() {
      return {
        status: "interaction-required",
        toolCallId: "export-call",
        interaction: {
          id: "export-selection",
          toolCallId: "export-call",
          kind: "multi-select",
          title: "选择导出内容",
          message: "请选择要保存的内容。",
          createdAt: timestamp,
          options: [
            { id: "jd-1", label: "JD" },
            { id: "greeting-1", label: "沟通话术" },
          ],
          initialOptionIds: [],
          minimumSelections: 1,
        },
        reused: false,
      };
    },
    onResolve(input) {
      resolved.push(input);
      return {
        status: "completed",
        toolCallId: "export-call",
        output: {},
        presentation: {
          kind: "content-exported",
          message: "已保存",
          markdownPath: "D:\\data\\exports\\会话资料(1).md",
          contentCount: 2,
        },
        reused: false,
      };
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/export", () => frame(view).includes("/export"));
    await writeAndWait(view, keys.enter, () => frame(view).includes("选择导出内容"));
    await writeAndWait(view, " ", () => frame(view).includes("› [x] JD"));
    await writeAndWait(view, keys.down, () => frame(view).includes("› [ ] 沟通话术"));
    await writeAndWait(view, " ", () => frame(view).includes("› [x] 沟通话术"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("已保存至 D:\\data\\exports"));

    expect(resolved).toEqual([
      expect.objectContaining({
        interactionId: "export-selection",
        value: ["jd-1", "greeting-1"],
      }),
    ]);
    expect(calls).toEqual([]);
  } finally {
    dispose(view);
  }
});

test("shows JD analysis status and opens the created Job conversation", async () => {
  const slashInputs: ExecuteSlashCommandInput[] = [];
  let completeJob: ((result: ToolExecutionResult) => void) | undefined;
  const jobResult = new Promise<ToolExecutionResult>((resolve) => {
    completeJob = resolve;
  });
  const jobSession: SessionRecord = {
    ...createSession("job-session", "招聘单位 / TypeScript 工程师", {
      turns: [
        {
          id: "job-user",
          role: "user",
          content: "已导入 JD。",
          status: "completed",
          createdAt: timestamp,
        },
        {
          id: "job-assistant",
          role: "assistant",
          content: "招聘单位 / TypeScript 工程师\n技术栈要求：TypeScript",
          status: "completed",
          createdAt: timestamp,
        },
      ],
    }),
    kind: "job",
    profileId: "profile-1",
    jobId: "job-1",
  };
  const { view, calls } = renderApp({
    async onSlash(input) {
      slashInputs.push(input);
      return jobResult;
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/job ", () => frame(view).includes("/job"));
    await writeAndWait(view, "\u001B[200~第一行\n第二行\u001B[201~", () =>
      frame(view).includes("第二行"),
    );
    await writeAndWait(view, keys.enter, () => frame(view).includes("正在分析 JD"));
    completeJob?.({
      status: "completed",
      toolCallId: "job-call",
      output: {},
      presentation: {
        kind: "job-created",
        message: "已创建 Job",
        job: {
          id: "job-1",
          profileId: "profile-1",
          company: "招聘单位",
          role: "TypeScript 工程师",
          jdPath: "jobs/job-1/jd.md",
          techStack: ["TypeScript"],
          responsibilities: [],
          requirements: [],
          createdAt: timestamp,
          updatedAt: timestamp,
        },
        session: jobSession,
        summary: "招聘单位 / TypeScript 工程师",
        jdPath: "D:\\data\\jobs\\job-1\\jd.md",
      },
      reused: false,
    });
    await waitFor(() => frame(view).includes("当前：招聘单位 / TypeScript 工程师"));

    expect(slashInputs[0]?.command).toBe("/job 第一行\n第二行");
    expect(frame(view)).toContain("技术栈要求：TypeScript");
    expect(frame(view)).toContain("Job 已创建，JD 保存至 D:\\data\\jobs");
    expect(calls).toEqual([]);
  } finally {
    dispose(view);
  }
});

test("resolves confirm, select, and multi-select pages with keyboard controls", async () => {
  const interactions: PendingInteraction[] = [
    {
      id: "confirm-1",
      toolCallId: "tool-1",
      kind: "confirm",
      title: "确认保存",
      message: "需要保存吗？",
      createdAt: timestamp,
    },
    {
      id: "select-1",
      toolCallId: "tool-2",
      kind: "select",
      title: "选择 Profile",
      message: "请选择。",
      createdAt: timestamp,
      options: [
        { id: "profile-1", label: "Profile One" },
        { id: "profile-2", label: "Profile Two" },
      ],
    },
    {
      id: "multi-1",
      toolCallId: "tool-3",
      kind: "multi-select",
      title: "选择导出内容",
      message: "请选择。",
      createdAt: timestamp,
      options: [
        { id: "jd", label: "JD" },
        { id: "introduction", label: "自我介绍" },
      ],
      initialOptionIds: ["jd"],
    },
  ];

  for (const interaction of interactions) {
    const resolved: ResolveInteractionInput[] = [];
    const session = createSession("session-1", "Interactive", {
      pendingInteraction: interaction,
    });
    const { view } = renderApp({
      sessions: [session],
      onResolve(input) {
        resolved.push(input);
      },
    });

    try {
      await writeAndWait(view, keys.enter, () => frame(view).includes(interaction.title));

      if (interaction.kind === "select") {
        await writeAndWait(view, keys.down, () => frame(view).includes("› Profile Two"));
      }

      if (interaction.kind === "multi-select") {
        await writeAndWait(view, keys.down, () => frame(view).includes("› [ ] 自我介绍"));
        await writeAndWait(view, " ", () => frame(view).includes("› [x] 自我介绍"));
      }

      view.stdin.write(keys.right);
      await waitFor(() => resolved.length === 1);

      expect(resolved[0]?.interactionId).toBe(interaction.id);
      if (interaction.kind === "confirm") {
        expect(resolved[0]?.value).toBe(true);
      } else if (interaction.kind === "select") {
        expect(resolved[0]?.value).toBe("profile-2");
      } else {
        expect(resolved[0]?.value).toEqual(["jd", "introduction"]);
      }
    } finally {
      dispose(view);
    }
  }
});

test("edits a persisted profile form and opens the created profile session", async () => {
  const form: PendingInteraction = {
    id: "profile-form",
    toolCallId: "profile-add",
    kind: "form",
    title: "确认个人信息",
    message: "请检查整理结果。",
    createdAt: timestamp,
    fields: [
      { id: "name", label: "姓名", type: "text", required: true, initialValue: "档案甲" },
      {
        id: "targetRole",
        label: "目标岗位",
        type: "text",
        required: true,
        initialValue: "TypeScript 工程师",
      },
      {
        id: "markdown",
        label: "个人信息 Markdown",
        type: "textarea",
        required: true,
        initialValue: "# 档案甲\n\n## 基本信息",
      },
    ],
  };
  const profileSession: SessionRecord = {
    ...createSession("profile-session", "档案甲同学 / TypeScript 工程师"),
    kind: "profile",
    profileId: "profile-1",
  };
  const resolved: ResolveInteractionInput[] = [];
  const { view } = renderApp({
    sessions: [createSession("session-1", "Owner", { pendingInteraction: form })],
    onResolve(input) {
      resolved.push(input);
      return {
        status: "completed",
        toolCallId: "profile-add",
        output: {},
        presentation: {
          kind: "profile-created",
          message: "个人信息已保存",
          profile: {
            id: "profile-1",
            name: "档案甲同学",
            targetRole: "TypeScript 工程师",
            markdownPath: "profiles/profile-1/档案甲同学-TypeScript 工程师(1).md",
            createdAt: timestamp,
            updatedAt: timestamp,
          },
          session: profileSession,
          markdownPath: "D:\\data\\profiles\\profile-1\\档案甲同学-TypeScript 工程师(1).md",
        },
        reused: false,
      };
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("确认个人信息"));
    expect(frame(view)).toContain("档案甲");
    await writeAndWait(view, "同学", () => frame(view).includes("档案甲同学"));
    await writeAndWait(view, keys.down, () => frame(view).includes("› 目标岗位"));
    view.stdin.write(keys.enter);
    await waitFor(() => resolved.length === 1 && frame(view).includes("当前：档案甲同学"));

    expect(resolved[0]?.value).toEqual({
      name: "档案甲同学",
      targetRole: "TypeScript 工程师",
      markdown: "# 档案甲\n\n## 基本信息",
    });
    expect(frame(view)).toContain("个人信息已保存至 D:\\data\\profiles");
  } finally {
    dispose(view);
  }
});

test("cancels an in-progress slash profile analysis on confirmed back", async () => {
  let aborted = false;
  const { view } = renderApp({
    onSlash(input) {
      return new Promise<ToolExecutionResult>((_resolve, reject) => {
        input.signal?.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(new Error("aborted"));
          },
          { once: true },
        );
      });
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "/add resume.md", () => frame(view).includes("/add resume.md"));
    await writeAndWait(view, keys.enter, () => frame(view).includes("正在分析简历"));
    view.stdin.write(keys.escape);
    await waitFor(() => aborted && frame(view).includes("请求已取消"));
  } finally {
    dispose(view);
  }
});

test("deletes only after explicit confirmation and defaults to cancel", async () => {
  const deleted: string[] = [];
  const { view } = renderApp({
    onDelete: async (id) => {
      deleted.push(id);
    },
  });
  try {
    await writeAndWait(view, keys.tab, () => frame(view).includes("› 分析职位"));
    await writeAndWait(view, keys.tab, () => frame(view).includes("› First"));
    await writeAndWait(view, keys.ctrlX, () => frame(view).includes("确认删除"));
    expect(deleted).toEqual([]);
    await writeAndWait(view, keys.enter, () => frame(view).includes("已拒绝"));
    expect(deleted).toEqual([]);
    await writeAndWait(view, keys.ctrlX, () => frame(view).includes("确认删除"));
    await writeAndWait(view, keys.up, () => frame(view).includes("› 确认"));
    view.stdin.write(keys.enter);
    await waitFor(() => deleted.length === 1);
    expect(deleted).toEqual(["session-1"]);
  } finally {
    dispose(view);
  }
});

test("does not treat Ctrl+X as approval on a non-delete confirmation", async () => {
  const interaction: PendingInteraction = {
    id: "save-confirm",
    toolCallId: "save-call",
    kind: "confirm",
    title: "保存沟通话术",
    message: "需要保存吗？",
    createdAt: timestamp,
  };
  const resolved: ResolveInteractionInput[] = [];
  const { view } = renderApp({
    sessions: [createSession("session-1", "Owner", { pendingInteraction: interaction })],
    onResolve(input) {
      resolved.push(input);
    },
  });
  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("保存沟通话术"));
    view.stdin.write(keys.ctrlX);
    view.stdin.write(keys.ctrlX);
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
    expect(resolved).toEqual([]);
    expect(frame(view)).toContain("需要保存吗");
  } finally {
    dispose(view);
  }
});

test("returns on one Esc, preserves home drafts, and exits on one idle Ctrl+C", async () => {
  let exits = 0;
  const { view } = renderApp({
    onExit: () => {
      exits++;
    },
  });
  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, keys.escape, () => frame(view).includes("今天想准备什么？"));
    await writeAndWait(view, "未发送的输入", () => frame(view).includes("未发送的输入"));
    view.stdin.write(keys.escape);
    await new Promise<void>((resolve) => setTimeout(resolve, 20));
    expect(exits).toBe(0);
    expect(frame(view)).toContain("未发送的输入");
    view.stdin.write(keys.ctrlC);
    await waitFor(() => exits === 1);
  } finally {
    dispose(view);
  }
});

test("blocks duplicate submission while running and cancels on confirmed back", async () => {
  const calls: string[] = [];
  let markStarted: (() => void) | undefined;
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  let aborted = false;
  const conversation: SessionConversation = {
    sessionId: "session-1",
    async *run(input: string, options?: AgentRunOptions): AsyncIterable<AgentEvent> {
      calls.push(input);
      markStarted?.();
      yield { type: "message.delta", text: "等待中" };
      await new Promise<void>((_resolve, reject) => {
        options?.signal?.addEventListener(
          "abort",
          () => {
            aborted = true;
            reject(options.signal?.reason);
          },
          { once: true },
        );
      });
    },
  };
  const { view } = renderApp({
    conversations: new Map([["session-1", conversation]]),
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "first", () => frame(view).includes("first"));
    view.stdin.write(keys.enter);
    await started;
    view.stdin.write("second");
    view.stdin.write(keys.enter);
    expect(calls).toEqual(["first"]);

    view.stdin.write(keys.escape);
    await waitFor(() => aborted && frame(view).includes("请求已取消"));
    expect(frame(view)).toContain("等待中");
    expect(calls).toEqual(["first"]);
  } finally {
    dispose(view);
  }
});

test("shows and resolves an Agent tool interaction before conversation completion", async () => {
  const interaction: PendingInteraction = {
    id: "agent-confirm",
    toolCallId: "agent-call",
    kind: "confirm",
    title: "保存结果",
    message: "确认执行此操作吗？",
    createdAt: timestamp,
  };
  const resolved: ResolveInteractionInput[] = [];
  const conversation: SessionConversation = {
    sessionId: "session-1",
    async *run(_input, options): AsyncIterable<AgentEvent> {
      yield {
        type: "tool.status",
        toolCallId: "agent-call",
        status: "running",
        message: "正在准备操作…",
      };
      yield { type: "interaction.requested", toolCallId: "agent-call", interaction };
      const result = await options?.requestInteraction?.({
        toolCallId: "agent-call",
        interaction,
      });
      if (result?.status !== "completed") {
        throw new Error("interaction did not complete");
      }
      yield {
        type: "interaction.resolved",
        toolCallId: "agent-call",
        outcome: "completed",
      };
      yield {
        type: "tool.status",
        toolCallId: "agent-call",
        status: "completed",
        message: "操作已完成。",
      };
      yield { type: "message.delta", text: "已经继续回答。" };
      yield { type: "message.completed", text: "已经继续回答。" };
    },
  };
  const { view } = renderApp({
    conversations: new Map([["session-1", conversation]]),
    onResolve(input) {
      resolved.push(input);
      return {
        status: "completed",
        toolCallId: "agent-call",
        output: {},
        presentation: { kind: "message", message: "操作已完成。" },
        reused: false,
      };
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "请执行", () => frame(view).includes("请执行"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("确认执行此操作吗"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("已经继续回答"));

    expect(resolved).toEqual([
      expect.objectContaining({
        sessionId: "session-1",
        interactionId: "agent-confirm",
        value: true,
      }),
    ]);
  } finally {
    dispose(view);
  }
});

test("keeps consuming events when save confirmation follows a completed answer", async () => {
  const interaction: PendingInteraction = {
    id: "save-after-answer",
    toolCallId: "save-content-1",
    kind: "confirm",
    title: "保存沟通话术",
    message: "已为您生成沟通话术，需要保存吗？",
    createdAt: timestamp,
    confirmLabel: "保存",
    cancelLabel: "暂不保存",
  };
  const conversation: SessionConversation = {
    sessionId: "session-1",
    async *run(_input, options): AsyncIterable<AgentEvent> {
      yield { type: "message.delta", text: "可直接发送：您好，期待沟通。" };
      yield { type: "message.completed", text: "可直接发送：您好，期待沟通。" };
      yield { type: "interaction.requested", toolCallId: "save-content-1", interaction };
      const result = await options?.requestInteraction?.({
        toolCallId: "save-content-1",
        interaction,
      });
      if (result?.status === "completed") {
        yield {
          type: "tool.status",
          toolCallId: "save-content-1",
          status: "completed",
          message: result.presentation.message,
          presentation: result.presentation,
        };
      }
    },
  };
  const { view } = renderApp({
    conversations: new Map([["session-1", conversation]]),
    onResolve() {
      return {
        status: "completed",
        toolCallId: "save-content-1",
        output: {},
        presentation: {
          kind: "content-exported",
          message: "已保存至 D:\\data\\exports\\沟通话术(1).md",
          markdownPath: "D:\\data\\exports\\沟通话术(1).md",
          contentCount: 1,
        },
        reused: false,
      };
    },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "生成话术", () => frame(view).includes("生成话术"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("已为您生成沟通话术，需要保存吗"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("已保存至 D:\\data\\exports"));
    expect(frame(view)).toContain("可直接发送：您好，期待沟通。");
  } finally {
    dispose(view);
  }
});

test("scrolls a long conversation with PageUp and PageDown", async () => {
  const turns: TurnRecord[] = [];

  for (let index = 1; index <= 8; index += 1) {
    turns.push(
      {
        id: `user-${index}`,
        role: "user",
        content: `question-${index}`,
        status: "completed",
        createdAt: timestamp,
      },
      {
        id: `assistant-${index}`,
        role: "assistant",
        content: `answer-${index}`,
        status: "completed",
        createdAt: timestamp,
      },
    );
  }

  const session = createSession("session-1", "Long", { turns });
  const { view } = renderApp({ sessions: [session] });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("question-8"));
    expect(frame(view)).not.toContain("question-1");
    await writeAndWait(view, keys.pageUp, () => frame(view).includes("question-1"));
    expect(frame(view)).not.toContain("question-8");
    await writeAndWait(view, keys.pageDown, () => frame(view).includes("question-8"));
  } finally {
    dispose(view);
  }
});

test("scrolls within one long assistant reply by rendered lines", async () => {
  const response = [
    "start-marker",
    ...Array.from({ length: 16 }, (_, index) => `middle-${index + 1}`),
    "end-marker",
  ].join("\n");
  const session = createSession("session-1", "Long reply", {
    turns: [
      {
        id: "assistant-long",
        role: "assistant",
        content: response,
        status: "completed",
        createdAt: timestamp,
      },
    ],
  });
  const { view } = renderApp({
    sessions: [session],
    viewport: { columns: 50, rows: 20 },
  });

  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("end-marker"));
    expect(frame(view)).not.toContain("start-marker");
    for (let page = 0; page < 5 && !frame(view).includes("start-marker"); page += 1) {
      const previous = frame(view);
      await writeAndWait(view, keys.pageUp, () => frame(view) !== previous);
    }
    expect(frame(view)).toContain("start-marker");
    expect(frame(view)).not.toContain("end-marker");
  } finally {
    dispose(view);
  }
});

test("renders useful compact output without an interactive terminal", () => {
  const session = createSession("session-1", "窄终端会话");
  const props: AppProps = {
    initialSessions: [session],
    initialSessionId: session.id,
    getConversation: () => createImmediateConversation(session.id, []),
    executeCommand: async () => ({
      status: "failed",
      toolCallId: "unused",
      message: "unused",
      reused: false,
    }),
    executeSlashCommand: async () => ({
      status: "failed",
      toolCallId: "unused",
      message: "unused",
      reused: false,
    }),
    resolveInteraction: async () => ({
      status: "failed",
      toolCallId: "unused",
      message: "unused",
      reused: false,
    }),
    viewport: { columns: 40, rows: 20 },
  };

  const output = renderToString(<App {...props} />, { columns: 40 });

  expect(output).toContain("daijob");
  expect(output).toContain("窄终端会话");
  expect(output).toContain("Enter 开始新任务 · Tab 任务捷径");
  expect(output).toContain("Ctrl+C 退出");
});

test("adapts the active TUI when the viewport becomes narrow", async () => {
  const { view, props } = renderApp({ viewport: { columns: 90, rows: 24 } });
  try {
    expect(frame(view)).toContain("Enter 开始新任务");
    view.rerender(<App {...props} viewport={{ columns: 40, rows: 16 }} />);
    await waitFor(() => frame(view).includes("Enter 开始新任务 · Tab 任务捷径"));
    expect(frame(view)).toContain("资料：未设置");
  } finally {
    dispose(view);
  }
});

test("shows the active Profile and a persisted Agent welcome message", async () => {
  const profileSession: SessionRecord = {
    ...createSession("profile-session", "档案甲 / TypeScript 工程师"),
    kind: "profile",
    profileId: "profile-1",
  };
  const agentSession: SessionRecord = {
    ...createSession("agent-session", "求职 Agent", {
      turns: [
        {
          id: "welcome-1",
          role: "assistant",
          content: "已选择个人信息。你想完成什么？",
          status: "completed",
          createdAt: timestamp,
        },
      ],
    }),
    profileId: "profile-1",
  };
  const { view } = renderApp({
    sessions: [agentSession, profileSession],
    initialSessionId: agentSession.id,
  });
  try {
    expect(frame(view)).toContain("我的资料：已设置");
    await writeAndWait(view, keys.enter, () => frame(view).includes("你想完成什么"));
    expect(frame(view)).not.toContain("你：");
  } finally {
    dispose(view);
  }
});

test("adds a recovery suggestion when the model conversation fails", async () => {
  const conversation: SessionConversation = {
    sessionId: "session-1",
    async *run(): AsyncIterable<AgentEvent> {
      yield { type: "error", error: new ModelRequestError("network") };
    },
  };
  const { view } = renderApp({
    conversations: new Map([["session-1", conversation]]),
  });
  try {
    await writeAndWait(view, keys.enter, () => frame(view).includes("还没有对话"));
    await writeAndWait(view, "hello", () => frame(view).includes("hello"));
    view.stdin.write(keys.enter);
    await waitFor(() => frame(view).includes("无法连接模型服务"));
    expect(frame(view)).toContain("Ctrl+D 技术详情");
  } finally {
    dispose(view);
  }
});

test("uses textual selection labels in screen reader mode", () => {
  const previousValue = process.env.INK_SCREEN_READER;
  process.env.INK_SCREEN_READER = "true";
  const { view } = renderApp();

  try {
    expect(frame(view)).toContain("未选择 First");
    expect(frame(view)).toContain("textbox: (multiline) 新任务输入框");
  } finally {
    if (previousValue === undefined) {
      delete process.env.INK_SCREEN_READER;
    } else {
      process.env.INK_SCREEN_READER = previousValue;
    }
    dispose(view);
  }
});
