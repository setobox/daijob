import { Box, Text, useApp, useInput, useWindowSize } from "ink";
import { useCallback, useEffect, useReducer, useRef } from "react";
import type { ApplicationRuntime } from "../bootstrap.js";
import { formatCliError } from "../cli-errors.js";
import type { DataRootCandidate, DataRootSelection } from "../storage/index.js";
import { App } from "./app.js";

type StartupChoice = Extract<DataRootSelection, { kind: "none" | "choice" }>;

type StartupState =
  | { phase: "select"; selectedIndex: number }
  | { phase: "loading"; selectedIndex: number }
  | { phase: "error"; selectedIndex: number; message: string }
  | { phase: "ready"; runtime: ApplicationRuntime };

type StartupAction =
  | { type: "move"; delta: -1 | 1; candidateCount: number }
  | { type: "loading" }
  | { type: "failed"; message: string }
  | { type: "ready"; runtime: ApplicationRuntime }
  | { type: "retry" };

function startupReducer(state: StartupState, action: StartupAction): StartupState {
  if (action.type === "ready") {
    return { phase: "ready", runtime: action.runtime };
  }
  if (state.phase === "ready") {
    return state;
  }
  if (action.type === "loading") {
    return { phase: "loading", selectedIndex: state.selectedIndex };
  }
  if (action.type === "failed") {
    return {
      phase: "error",
      selectedIndex: state.selectedIndex,
      message: action.message,
    };
  }
  if (action.type === "retry") {
    return { phase: "select", selectedIndex: state.selectedIndex };
  }
  if (action.type === "move" && state.phase === "select") {
    return {
      ...state,
      selectedIndex: Math.min(
        Math.max(0, action.candidateCount - 1),
        Math.max(0, state.selectedIndex + action.delta),
      ),
    };
  }
  return state;
}

function rootLabel(candidate: DataRootCandidate): string {
  return candidate.scope === "global" ? "用户全局目录" : "当前项目目录";
}

export interface StartupAppProps {
  selection: DataRootSelection;
  loadRuntime(this: void, candidate: DataRootCandidate): Promise<ApplicationRuntime>;
  onExit?(this: void): void;
}

export function StartupApp({ selection, loadRuntime, onExit }: StartupAppProps) {
  const { exit } = useApp();
  const windowSize = useWindowSize();
  const [state, dispatch] = useReducer(startupReducer, {
    phase: selection.kind === "automatic" ? "loading" : "select",
    selectedIndex:
      selection.kind === "automatic"
        ? selection.candidates.findIndex((candidate) => candidate.path === selection.candidate.path)
        : 0,
  });
  const mounted = useRef(true);
  const loading = useRef(false);
  const automaticStarted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const loadCandidate = useCallback(
    async (candidate: DataRootCandidate) => {
      if (loading.current) {
        return;
      }
      loading.current = true;
      dispatch({ type: "loading" });
      try {
        // Invoke inside the try: a Promise-returning callback may still throw synchronously.
        const runtime = await loadRuntime(candidate);
        if (mounted.current) {
          dispatch({ type: "ready", runtime });
        }
      } catch (error) {
        if (mounted.current) {
          dispatch({ type: "failed", message: formatCliError(error) });
        }
      } finally {
        loading.current = false;
      }
    },
    [loadRuntime],
  );

  useEffect(() => {
    if (selection.kind === "automatic" && !automaticStarted.current) {
      automaticStarted.current = true;
      void loadCandidate(selection.candidate);
    }
  }, [selection, loadCandidate]);

  function requestExit() {
    onExit?.();
    mounted.current = false;
    exit();
  }

  function selectCurrent() {
    if (state.phase !== "select") {
      return;
    }
    const candidate = selection.candidates[state.selectedIndex];
    if (!candidate) {
      return;
    }
    void loadCandidate(candidate);
  }

  useInput(
    (input, key) => {
      if ((key.ctrl && input.toLowerCase() === "c") || key.escape) {
        requestExit();
        return;
      }
      if (state.phase === "error" && (key.return || key.leftArrow)) {
        if (selection.kind === "automatic") {
          void loadCandidate(selection.candidate);
        } else {
          dispatch({ type: "retry" });
        }
        return;
      }
      if (state.phase !== "select") {
        return;
      }
      if (key.upArrow || key.downArrow) {
        dispatch({
          type: "move",
          delta: key.upArrow ? -1 : 1,
          candidateCount: selection.candidates.length,
        });
      } else if (key.return || key.rightArrow) {
        selectCurrent();
      }
    },
    { isActive: state.phase !== "ready" },
  );

  if (state.phase === "ready") {
    return <App {...state.runtime} />;
  }

  const columns = Math.max(20, windowSize.columns ?? 80);
  const reason =
    selection.kind === "none"
      ? "首次运行，请选择 daijob 数据保存位置。"
      : selection.kind === "automatic"
        ? "正在使用已有 daijob 数据目录。"
        : "检测到两处 daijob 数据目录，请选择本次使用的位置。";

  return (
    <Box flexDirection="column" width={columns} paddingX={columns < 60 ? 0 : 1}>
      <Text bold color="cyan">
        daijob · 数据目录
      </Text>
      <Text>{reason}</Text>
      <Text dimColor>数据默认以明文保存在本地；Profile、JD 和会话内容会发送给配置的模型服务。</Text>
      <Text> </Text>
      <Box flexDirection="column" aria-role="listbox" aria-label="数据目录选择">
        {selection.candidates.map((candidate, index) => {
          const selected = index === state.selectedIndex;
          return (
            <Box
              key={`${candidate.scope}:${candidate.path}`}
              flexDirection="column"
              aria-role="option"
              aria-state={{ selected }}
              aria-label={`${rootLabel(candidate)}：${candidate.path}`}
            >
              <Text {...(selected ? { color: "cyan" as const } : {})} bold={selected}>
                {selected ? "› " : "  "}
                {rootLabel(candidate)} {candidate.exists ? "（已存在）" : "（将创建）"}
              </Text>
              <Text dimColor> {candidate.path}</Text>
            </Box>
          );
        })}
      </Box>
      <Text> </Text>
      {state.phase === "loading" ? <Text color="cyan">正在打开数据目录…</Text> : null}
      {state.phase === "error" ? (
        <>
          <Text color="yellow">启动遇到问题：{state.message}</Text>
          <Text color="yellow">
            {selection.kind === "automatic" ? "按 Enter 重试。" : "按 Enter 返回选择。"}
          </Text>
        </>
      ) : null}
      {state.phase === "select" ? <Text dimColor>↑↓ 选择 · Enter/→ 确认</Text> : null}
      <Text dimColor>Esc 或 Ctrl+C 退出</Text>
    </Box>
  );
}

export function DataRootChoiceSummary({ selection }: { selection: StartupChoice }) {
  return (
    <Box flexDirection="column">
      <Text color="yellow">
        {selection.kind === "none"
          ? "首次运行需要选择数据目录。"
          : "检测到用户全局和当前项目两处数据目录。"}
      </Text>
      {selection.candidates.map((candidate) => (
        <Text key={`${candidate.scope}:${candidate.path}`}>
          {rootLabel(candidate)}：{candidate.path} {candidate.exists ? "（已存在）" : "（将创建）"}
        </Text>
      ))}
      <Text>请在交互式终端运行 daijob 完成选择。</Text>
    </Box>
  );
}
