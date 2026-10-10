import { Box, Text, useInput, usePaste, useWindowSize } from "ink";
import { useEffect, useReducer, useRef } from "react";
import { LlmConfigError } from "../config.js";
import {
  isEnvironmentReference,
  providerNameSchema,
  providerURLSchema,
  type Provider,
  type ProviderFile,
  type ProviderService,
  type ProviderResolution,
} from "../providers/service.js";
import { InputField } from "./input-field.js";
import { wrapText } from "./conversation-layout.js";
import { terminalContentRows } from "./terminal-viewport.js";
import {
  createInputEditor,
  inputValue,
  insertInput,
  moveInputCursor,
  moveInputCursorTo,
  removeInputBackward,
  removeInputForward,
  type InputEditorState,
} from "./input-editor.js";

type Step = "loading" | "invalid" | "list" | "name" | "url" | "model" | "auth" | "key" | "summary";
interface WizardState {
  step: Step;
  file?: ProviderFile | undefined;
  editingName?: string | undefined;
  draft: { name: string; baseURL: string; modelId: string; type: "api_key" | "none"; key: string };
  editor: InputEditorState;
  selected: number;
  busy: boolean;
  scroll?: number | undefined;
  showReason: boolean;
  message?: string | undefined;
}
const emptyDraft: WizardState["draft"] = {
  name: "",
  baseURL: "",
  modelId: "",
  type: "api_key",
  key: "",
};
type Action =
  | { type: "patch"; value: Partial<WizardState> }
  | { type: "edit"; editor: InputEditorState };
function reducer(state: WizardState, action: Action): WizardState {
  return action.type === "patch"
    ? { ...state, ...action.value }
    : { ...state, editor: action.editor, message: undefined, scroll: undefined };
}
const labels = {
  name: "配置名称：",
  url: "接口地址：",
  model: "模型 ID：",
  auth: "鉴权方式：",
  key: "API 密钥或环境变量名：",
};
const suggestions = { name: "openai-compatible", url: "https://api.openai.com/v1" };
export interface ProviderWizardProps {
  service: ProviderService;
  onClose(this: void, saved: boolean): void;
  reason?: Exclude<ProviderResolution, { status: "ready" }>;
  viewport?: { columns: number; rows: number };
}

export function ProviderWizard({ service, onClose, reason, viewport }: ProviderWizardProps) {
  const size = useWindowSize();
  const columns = Math.max(20, viewport?.columns ?? size.columns);
  const rows = terminalContentRows(viewport?.rows ?? size.rows);
  const [state, dispatch] = useReducer(reducer, {
    step: "loading",
    draft: emptyDraft,
    editor: createInputEditor(),
    selected: 0,
    busy: false,
    showReason: true,
  });
  const mounted = useRef(true);
  const saving = useRef(false);
  const testing = useRef<AbortController | undefined>(undefined);
  const fieldValues = useRef<Partial<Record<"name" | "url" | "model" | "key", string>>>({});
  const fieldActive = ["name", "url", "model", "key"].includes(state.step) && !state.busy;
  const suggestion =
    state.step === "name" || state.step === "url" ? suggestions[state.step] : undefined;
  const names = Object.keys(state.file?.providers ?? {});
  const options = [
    ...names.map((name) => `${name === state.file?.activeProvider ? "[当前] " : ""}${name} — 启用`),
    "新增配置",
    "编辑当前配置",
    "取消并返回",
    "测试当前配置连接",
  ];

  async function load() {
    dispatch({ type: "patch", value: { step: "loading", message: undefined } });
    const result = await service.load();
    if (!mounted.current) return;
    if (result.status === "invalid") {
      dispatch({ type: "patch", value: { step: "invalid", message: result.message } });
    } else {
      dispatch({
        type: "patch",
        value: {
          step: result.status === "loaded" ? "list" : "name",
          file: result.status === "loaded" ? result.file : undefined,
          selected: 0,
        },
      });
    }
  }
  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
      testing.current?.abort();
    };
  }, []);

  function step(next: Step, value = "") {
    dispatch({
      type: "patch",
      value: {
        step: next,
        editor: createInputEditor(value),
        message: undefined,
        scroll: undefined,
        showReason: false,
        selected: 0,
      },
    });
  }
  function warn(message: string) {
    dispatch({ type: "patch", value: { message } });
  }
  function back() {
    if (fieldActive) {
      fieldValues.current[state.step as "name" | "url" | "model" | "key"] = inputValue(
        state.editor,
      );
    }
    if (state.step === "name") {
      if (state.file) step("list");
      else onClose(false);
    } else if (state.step === "url") step("name", fieldValues.current.name ?? state.draft.name);
    else if (state.step === "model") step("url", fieldValues.current.url ?? state.draft.baseURL);
    else if (state.step === "auth") step("model", fieldValues.current.model ?? state.draft.modelId);
    else if (state.step === "key") step("auth");
    else if (state.step === "summary")
      step(state.draft.type === "none" ? "auth" : "key", fieldValues.current.key ?? "");
    else onClose(false);
  }
  async function save(action: () => Promise<void>) {
    if (saving.current) return;
    saving.current = true;
    dispatch({ type: "patch", value: { busy: true, message: "正在保存配置…" } });
    try {
      await action();
      if (mounted.current) onClose(true);
    } catch (error) {
      if (mounted.current)
        warn(error instanceof LlmConfigError ? error.message : "配置保存失败，请重试或取消。");
    } finally {
      saving.current = false;
      if (mounted.current) dispatch({ type: "patch", value: { busy: false } });
    }
  }
  async function test(provider: Provider) {
    if (testing.current || saving.current) return;
    const controller = new AbortController();
    testing.current = controller;
    dispatch({ type: "patch", value: { busy: true, message: "正在测试连接… Esc 取消测试" } });
    try {
      const result = await service.testConnection(provider, controller.signal);
      if (mounted.current) warn(result.message);
    } catch (error) {
      if (mounted.current) warn(error instanceof Error ? error.message : "连接测试未能完成。");
    } finally {
      testing.current = undefined;
      if (mounted.current) dispatch({ type: "patch", value: { busy: false } });
    }
  }
  function submit() {
    const value = inputValue(state.editor).trim();
    const draft = state.draft;
    if (fieldActive) {
      fieldValues.current[state.step as "name" | "url" | "model" | "key"] = inputValue(
        state.editor,
      );
      if (!value && suggestion) {
        warn("请输入内容，或按 Tab 使用建议值。");
        return;
      }
    }
    if (state.step === "invalid") {
      void load();
      return;
    }
    if (state.step === "list") {
      if (state.selected === names.length + 3) {
        const provider = state.file?.providers[state.file.activeProvider];
        if (provider) void test(provider);
        return;
      }
      const name = names[state.selected];
      if (name) {
        void save(() => service.activate(name));
        return;
      }
      if (state.selected === names.length + 2) {
        onClose(false);
        return;
      }
      const editingName =
        state.selected === names.length + 1 ? state.file?.activeProvider : undefined;
      const provider = editingName ? state.file?.providers[editingName] : undefined;
      const nextDraft = provider
        ? {
            name: editingName!,
            baseURL: provider.baseURL,
            modelId: provider.modelId,
            type: provider.type,
            key: provider.type === "api_key" ? provider.key : "",
          }
        : { ...emptyDraft };
      fieldValues.current = {};
      dispatch({ type: "patch", value: { draft: nextDraft, editingName, selected: 0 } });
      step("name", nextDraft.name);
    } else if (state.step === "name") {
      if (!providerNameSchema.safeParse(value).success) {
        warn("请输入 1 至 80 字的配置名称。");
        return;
      }
      if (names.includes(value) && value !== state.editingName) {
        warn("配置名称已存在，请更换名称。");
        return;
      }
      dispatch({ type: "patch", value: { draft: { ...draft, name: value } } });
      step("url", fieldValues.current.url ?? draft.baseURL);
    } else if (state.step === "url") {
      if (!providerURLSchema.safeParse(value).success) {
        warn("请输入完整 HTTP/HTTPS 地址，不要在地址中填写密钥、查询参数或账号密码。");
        return;
      }
      dispatch({ type: "patch", value: { draft: { ...draft, baseURL: value } } });
      step("model", fieldValues.current.model ?? draft.modelId);
    } else if (state.step === "model") {
      if (!value) {
        warn("请输入模型 ID。");
        return;
      }
      dispatch({ type: "patch", value: { draft: { ...draft, modelId: value } } });
      step("auth");
    } else if (state.step === "auth") {
      step(draft.type === "none" ? "summary" : "key", fieldValues.current.key ?? "");
    } else if (state.step === "key") {
      if (!value && !draft.key) {
        warn("请输入 API 密钥或环境变量名。");
        return;
      }
      dispatch({ type: "patch", value: { draft: { ...draft, key: value || draft.key } } });
      step("summary");
    } else if (state.step === "summary") {
      const provider: Provider =
        draft.type === "none"
          ? { type: "none", baseURL: draft.baseURL, modelId: draft.modelId }
          : { type: "api_key", baseURL: draft.baseURL, modelId: draft.modelId, key: draft.key };
      if (state.selected === 1) void test(provider);
      else if (state.selected === 2) back();
      else void save(() => service.save(draft.name, provider, state.editingName));
    }
  }
  usePaste(
    (text) => {
      dispatch({ type: "edit", editor: insertInput(state.editor, text.replace(/[\r\n]/gu, "")) });
    },
    { isActive: fieldActive },
  );
  useInput((character, key) => {
    if (saving.current) return;
    if (testing.current) {
      if (key.escape || (key.ctrl && character === "c")) testing.current.abort();
      if (key.ctrl && character === "c") onClose(false);
      return;
    }
    if (key.ctrl && character === "c") {
      onClose(false);
      return;
    }
    if (key.escape) {
      back();
      return;
    }
    if (state.step === "loading") return;
    if (key.pageUp || key.pageDown) {
      dispatch({
        type: "patch",
        value: {
          scroll: Math.max(0, Math.min(maxScroll, scroll + (key.pageUp ? -bodyRows : bodyRows))),
        },
      });
      return;
    }
    if (key.tab) {
      if (fieldActive && suggestion && !inputValue(state.editor)) {
        dispatch({ type: "edit", editor: createInputEditor(suggestion) });
      }
      return;
    }
    if (key.return || (!fieldActive && key.rightArrow)) {
      submit();
      return;
    }
    if (!fieldActive && key.leftArrow) {
      back();
      return;
    }
    if (state.step === "list" && (key.upArrow || key.downArrow)) {
      dispatch({
        type: "patch",
        value: {
          selected: Math.max(
            0,
            Math.min(options.length - 1, state.selected + (key.upArrow ? -1 : 1)),
          ),
          scroll: undefined,
        },
      });
    } else if (state.step === "summary" && (key.upArrow || key.downArrow)) {
      dispatch({
        type: "patch",
        value: { selected: Math.max(0, Math.min(2, state.selected + (key.upArrow ? -1 : 1))) },
      });
    } else if (state.step === "auth" && (key.upArrow || key.downArrow)) {
      dispatch({
        type: "patch",
        value: {
          draft: { ...state.draft, type: key.upArrow ? "api_key" : "none" },
          message: undefined,
        },
      });
    } else if (fieldActive) {
      let editor = state.editor;
      if (key.leftArrow || key.rightArrow) editor = moveInputCursor(editor, key.leftArrow ? -1 : 1);
      else if (key.home || key.end) editor = moveInputCursorTo(editor, key.home ? "start" : "end");
      else if (key.backspace || key.delete)
        editor = key.backspace ? removeInputBackward(editor) : removeInputForward(editor);
      else if (key.ctrl && character === "u") editor = createInputEditor();
      else if (character && !key.ctrl && !key.meta)
        editor = insertInput(editor, character.replace(/[\r\n]/gu, ""));
      dispatch({ type: "edit", editor });
    }
  });
  const keyValue = inputValue(state.editor).trim() || state.draft.key;
  const keyDescription = (key: string) =>
    !key
      ? "未填写"
      : isEnvironmentReference(key)
        ? "已识别为环境变量引用（只解析一层）"
        : "已识别为直接密钥（明文保存）";
  type Line = { text: string; tone?: "cyan" | "yellow" | "dim" };
  const body: Line[] = [];
  function append(text: string, tone?: Line["tone"]) {
    body.push(...wrapText(text, columns).map((text) => ({ text, ...(tone ? { tone } : {}) })));
  }
  const steps = {
    name: [1, "名称", "给这套配置取个容易识别的名字。", "接口地址"],
    url: [2, "接口", "填写服务提供的 API 基础地址。", "模型 ID"],
    model: [3, "模型", "填写该服务可用的模型 ID。", "鉴权方式"],
    auth: [4, "鉴权", "选择服务要求的鉴权方式。", "确认配置"],
    key: [4, "鉴权", "填写密钥，或引用已设置的环境变量。", "确认配置"],
    summary: [5, "确认", "保存不会发送请求；测试连接需手动选择。", "保存并启用"],
  } as const;
  const progress = state.step in steps ? steps[state.step as keyof typeof steps] : undefined;
  if (progress) {
    append(`${progress[0]} / 5 · ${progress[1]}`, "cyan");
    append(progress[2]);
  }
  if (reason && state.showReason && state.step !== "invalid") {
    append(
      reason.reason === "missing-config" ? "尚未配置模型，请新增模型配置" : reason.message,
      "yellow",
    );
  }
  if (state.step === "loading") append("正在读取配置…");
  let anchor: number | undefined;
  if (state.step === "list") {
    append("选择配置启用，或新增、编辑配置：");
    options.forEach((option, index) => {
      if (index === state.selected) anchor = body.length;
      append(
        `${index === state.selected ? "› " : "  "}${option}`,
        index === state.selected ? "cyan" : undefined,
      );
    });
  }
  if (state.step === "key") {
    if (state.draft.key) append("已配置；留空保留，输入新值替换。");
    append(keyDescription(keyValue));
    append(
      "含下划线的全大写名称视为变量引用，如 MY_API_KEY。相同格式的真实密钥请通过环境变量提供。",
      "dim",
    );
  }
  if (state.step in labels) append(labels[state.step as keyof typeof labels]);
  if (state.step === "auth") {
    for (const type of ["api_key", "none"] as const) {
      if (state.draft.type === type) anchor = body.length;
      append(
        `${state.draft.type === type ? "› " : "  "}${type === "api_key" ? "API 密钥 / 环境变量引用" : "无需鉴权（本地服务）"}`,
        state.draft.type === type ? "cyan" : undefined,
      );
    }
  }
  if (state.step === "summary") {
    append("确认配置");
    append(`名称：${state.draft.name}`);
    append(`接口：${state.draft.baseURL}`);
    append(`模型：${state.draft.modelId}`);
    append(`鉴权：${state.draft.type === "none" ? "无需鉴权" : keyDescription(state.draft.key)}`);
    append("直接密钥将明文存储；环境变量引用只保存变量名。", "yellow");
    append(`保存位置：${service.path}`, "dim");
    ["保存并启用", "测试连接", "返回修改"].forEach((label, index) => {
      if (index === state.selected) anchor = body.length;
      append(
        `${index === state.selected ? "› " : "  "}${label}`,
        index === state.selected ? "cyan" : undefined,
      );
    });
  }
  // Errors remain scrollable in very small terminals instead of expanding the frame.
  const errors = state.message ? wrapText(state.message, columns) : [];
  const errorRows = Math.min(errors.length, 2);
  if (errors.length > errorRows) append(state.message!, "yellow");
  const hints = wrapText(
    state.step === "invalid" ? "Enter 重读 · Esc 返回" : "Enter 确认 · Esc 返回上一步",
    columns,
  );
  hints.push(...wrapText("Ctrl+C 取消", columns));
  if (suggestion) hints.push(...wrapText("Tab 使用建议值", columns));
  else if (state.step === "list" || state.step === "auth" || state.step === "summary")
    hints.push(...wrapText("↑↓ 选择", columns));
  if (progress && fieldActive) hints.push(...wrapText(`接下来：${progress[3]}`, columns));
  const actionRows = fieldActive ? 1 : 0;
  const available = Math.max(1, rows - 3 - actionRows - errorRows - hints.length);
  const overflowing = body.length > available;
  if (overflowing) hints.push("PgUp/PgDn 滚动");
  const bodyRows = Math.max(1, available - (overflowing ? 1 : 0));
  const maxScroll = Math.max(0, body.length - bodyRows);
  const defaultScroll =
    anchor === undefined ? (fieldActive ? maxScroll : 0) : Math.max(0, anchor - bodyRows + 1);
  const scroll = Math.min(maxScroll, state.scroll ?? defaultScroll);
  const title = ["list", "loading", "invalid"].includes(state.step)
    ? "模型配置"
    : state.editingName
      ? "编辑模型配置"
      : "新增模型配置";
  return (
    <Box flexDirection="column" width={columns}>
      <Text dimColor>{"─".repeat(columns)}</Text>
      <Text bold color="cyan">
        {title}
        {progress ? ` ${progress[0]} / 5` : ""}
      </Text>
      {body.slice(scroll, scroll + bodyRows).map((line, index) => (
        <Text
          key={index}
          wrap="truncate-end"
          {...(line.tone === "dim" ? { dimColor: true } : line.tone ? { color: line.tone } : {})}
        >
          {line.text || " "}
        </Text>
      ))}
      {fieldActive ? (
        <InputField
          editor={state.editor}
          active
          disabled={false}
          width={columns}
          height={1}
          appearance="plain"
          {...(suggestion ? { placeholder: suggestion } : {})}
          secret={state.step === "key"}
          label={labels[state.step as keyof typeof labels]}
        />
      ) : null}
      {errors.slice(0, errorRows).map((line, index) => (
        <Text key={index} color="yellow" wrap="truncate-end">
          {line}
        </Text>
      ))}
      <Text dimColor>{"─".repeat(columns)}</Text>
      {hints.map((line, index) => (
        <Text key={index} dimColor wrap="truncate-end">
          {line}
        </Text>
      ))}
    </Box>
  );
}
