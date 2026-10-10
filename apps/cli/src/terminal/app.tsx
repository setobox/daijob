import { useEffect, useState } from "react";
import { Box, Text, useApp, useWindowSize } from "ink";
import type { ProfileStore } from "../features/profile/store.ts";
import type { ConfirmedFact, ProfileContent } from "../features/profile/contracts.ts";
import { describeContent, factTitle, labels } from "../features/profile/forms.ts";
import { ProfileForm, createFormDraft, type FormDraft } from "../features/profile/form.tsx";
import { advanceDemo, cancelDemo, createDemo, type Demo } from "../features/tasks/demo.ts";
import { commands, matchingCommands, type CommandId } from "./commands.ts";
import { editor, editorView, editKey, insertText, layoutText, plainText } from "./editor.ts";
import { EditorView } from "./editor-view.tsx";
import { TerminalInput, useTerminalInput } from "./input.tsx";
import { emptyHistory, navigateInput, recordInput } from "./navigation.ts";
import { clamp, contains, fit, linkPositions, workspaceLayout } from "./layout.ts";
import { Lines, Links, palette, type Line, type Theme } from "./surface.tsx";
import type { MouseSource, MouseEvent } from "./mouse.ts";

type Page = "chat" | "me" | "jobs" | "resume" | "settings";
type Focus = "navigation" | "content" | "input";
type Form = { type: ProfileContent["type"]; fact?: ConfirmedFact; draft: FormDraft };
const navigation = [
  { id: "chat", label: "对话" },
  { id: "me", label: "资料" },
  { id: "jobs", label: "岗位" },
  { id: "resume", label: "简历" },
  { id: "settings", label: "设置" },
] as const;
const themes: { id: Theme; label: string }[] = [
  { id: "auto", label: "跟随终端" },
  { id: "dark", label: "深色" },
  { id: "light", label: "浅色" },
  { id: "none", label: "无彩色" },
];
export function App({ store, mouse }: { store: ProfileStore; mouse?: MouseSource }) {
  return (
    <TerminalInput {...(mouse ? { mouse } : {})}>
      <Workspace store={store} />
    </TerminalInput>
  );
}
function Workspace({ store }: { store: ProfileStore }) {
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();
  const [facts, setFacts] = useState(() => store.listFacts());
  const [page, setPage] = useState<Page>("chat");
  const [focus, setFocus] = useState<Focus>("input");
  const [navIndex, setNavIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [positions, setPositions] = useState<Record<string, { top: number; index: number }>>({});
  const [input, setInput] = useState(editor());
  const [history, setHistory] = useState(emptyHistory);
  const [inputTop, setInputTop] = useState<number | undefined>();
  const [overlay, setOverlay] = useState<"commands" | "help" | "more" | null>(null);
  const [forms, setForms] = useState<Record<string, Form>>({});
  const [formId, setFormId] = useState<string | null>(null);
  const form = formId ? forms[formId] : undefined;
  const [category, setCategory] = useState<ProfileContent["type"] | "all">("all");
  const [formVisible, setFormVisible] = useState(false);
  const [demo, setDemo] = useState<Demo | null>(null);
  const [theme, setTheme] = useState<Theme>("auto");
  const [notice, setNotice] = useState("");
  const layout = workspaceLayout(
    columns,
    rows,
    layoutText(input.text, Math.max(2, columns - 7)).lines.length,
  );
  const colors = palette(theme);
  const selected = facts.find((fact) => fact.id === selectedId);
  const nav =
    columns < 40 ? [...navigation.slice(0, 3), { id: "more", label: "更多" }] : [...navigation];
  const viewId = overlay ?? `${page}/${selectedId ?? "list"}/${sourceOpen}/${category}`;
  const position = positions[viewId] ?? { top: 0, index: 0 };
  const lines: Line[] = [];
  const addText = (text: string) =>
    lines.push(
      ...layoutText(plainText(text), layout.content.width).lines.map((text) => ({ text })),
    );
  if (overlay === "commands") {
    lines.push(
      ...commands.map((command) => ({
        text: `/${command.id} ${command.label}`,
        action: `command:${command.id}`,
      })),
    );
  } else if (overlay === "help") {
    addText(
      "聊天：Enter 换行 · Ctrl+S 提交\nTab 切区 · 方向键移动\nCtrl+P 命令 · Esc 返回\nCtrl+X 停止 · Ctrl+C 退出\n滚轮只滚动指针所在区域\n草稿仅在本次运行保留",
    );
    lines.push({ text: "关闭帮助", action: "back" });
  } else if (overlay === "more") {
    lines.push(
      { text: "简历（待实现）", action: "page:resume" },
      { text: "设置", action: "page:settings" },
    );
  } else if (page === "chat") {
    addText("通用对话 · 未配置模型");
    lines.push({ text: "整理我的经历 · 手动维护资料", action: "page:me" });
    if (demo) addText(`本地模拟 · ${demo.task.state.status}\n${demo.text}`);
    else addText("输入消息开始；未配置模型时保留草稿。\n/demo 可检查本地模拟输出，不调用网络。");
  } else if (page === "me") {
    if (selected) {
      lines.push({ text: "返回资料列表", action: "back" });
      if (sourceOpen) {
        for (const citation of selected.sources) {
          const source = store.getSource(citation.source.id, citation.source.revision);
          addText(
            `${source?.origin.kind === "user-statement" ? "用户自述" : (source?.origin.kind ?? "来源缺失")} · 修订 ${citation.source.revision}\n引用片段：${citation.quote}\n全文：${source?.text ?? "来源不可用，未替换为最新修订"}`,
          );
        }
      } else {
        lines.push(
          { text: "编辑资料", action: "command:edit" },
          { text: "查看来源", action: "source" },
        );
        addText(
          `${labels[selected.content.type]} · 已确认 · 修订 ${selected.revision}\n${describeContent(selected.content)}`,
        );
      }
    } else {
      lines.push(
        ...(["personal", "employment", "project", "skill"] as const).map((type) => ({
          text: `新增${labels[type]}`,
          action: `command:${type}`,
        })),
      );
      for (const [id, saved] of Object.entries(forms))
        lines.push({ text: `继续未保存表单 · ${labels[saved.type]}`, action: `form:${id}` });
      for (const id of ["all", "personal", "employment", "project", "skill"] as const)
        lines.push({
          text: `${category === id ? "✓ " : ""}${id === "all" ? "全部资料" : labels[id]}`,
          action: `category:${id}`,
        });
      if (!facts.length) addText("资料为空；无需模型即可手动新增。");
      lines.push(
        ...facts
          .filter((fact) => category === "all" || fact.content.type === category)
          .map((fact) => ({
            text: `${factTitle(fact.content)} · ${labels[fact.content.type]}`,
            action: `fact:${fact.id}`,
          })),
      );
    }
  } else if (page === "settings") {
    addText("显示设置 · 本次运行有效");
    lines.push(
      ...themes.map((item) => ({
        text: `${item.id === theme ? "✓ " : ""}${item.label}`,
        action: `theme:${item.id}`,
      })),
    );
    addText("模型设置待 P1.14 接入；当前未配置模型。");
    lines.push({ text: "快捷键帮助", action: "command:help" });
  } else
    addText(`${page === "jobs" ? "岗位" : "简历"}功能待 P2 实现。\n可先在资料页维护真实经历。`);
  if (notice && !overlay)
    lines.unshift(...layoutText(notice, layout.content.width).lines.map((text) => ({ text })));
  const top = clamp(position.top, lines.length - layout.content.height);
  const index = clamp(position.index, lines.length - 1);
  const displayed = lines.map((line, i) => ({
    ...line,
    selected: focus === "content" && i === index,
  }));
  const context = overlay
    ? { commands: "命令面板", help: "快捷键", more: "更多页面" }[overlay]
    : page === "me" && selected
      ? `资料 / ${labels[selected.content.type]} / ${factTitle(selected.content)}${sourceOpen ? " / 来源" : ""}`
      : (navigation.find((item) => item.id === page)?.label ?? "通用对话");
  useEffect(() => {
    if (!demo || !["queued", "running"].includes(demo.task.state.status)) return;
    const timer = setInterval(
      () => setDemo((current) => (current ? advanceDemo(current) : null)),
      160,
    );
    return () => clearInterval(timer);
  }, [demo?.task.id, demo?.task.state.status]);
  function locate(nextIndex: number, nextTop?: number) {
    const next = clamp(nextIndex, lines.length - 1);
    setPositions((current) => ({
      ...current,
      [viewId]: {
        index: next,
        top:
          nextTop ??
          (next < top
            ? next
            : next >= top + layout.content.height
              ? next - layout.content.height + 1
              : top),
      },
    }));
  }
  function go(next: Page) {
    setPage(next);
    setOverlay(null);
    setFormVisible(false);
    setFocus(next === "chat" ? "input" : "content");
    setNotice("");
  }
  function back() {
    if (overlay) {
      setOverlay(null);
      return;
    }
    if (sourceOpen) {
      setSourceOpen(false);
      return;
    }
    if (page === "me" && selectedId) {
      setSelectedId(null);
      return;
    }
    go("chat");
  }
  function openForm(type: ProfileContent["type"], fact?: ConfirmedFact) {
    const id = fact?.id ?? `new:${type}`;
    setForms((current) => ({
      ...current,
      [id]: current[id] ?? { type, ...(fact ? { fact } : {}), draft: createFormDraft(type, fact) },
    }));
    setFormId(id);
    setFormVisible(true);
    setPage("me");
    setNotice("");
  }
  function closeForm(discard: boolean) {
    setFormVisible(false);
    if (discard && formId) {
      setForms((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => id !== formId)),
      );
      setFormId(null);
    }
  }
  function runCommand(id: CommandId) {
    setOverlay(null);
    if (id === "chat" || id === "me" || id === "jobs" || id === "resume" || id === "settings") {
      go(id);
      return;
    }
    switch (id) {
      case "personal":
      case "employment":
      case "project":
      case "skill":
        openForm(id);
        break;
      case "edit":
        if (selected) {
          openForm(selected.content.type, selected);
        } else setNotice("请先打开一条资料");
        break;
      case "help":
        setOverlay("help");
        break;
      case "demo":
        if (demo && ["queued", "running"].includes(demo.task.state.status))
          setNotice("模拟正在进行，可用 Ctrl+X 停止");
        else {
          setDemo(createDemo());
          setNotice("本地模拟已开始；不会写入资料");
        }
        break;
      case "cancel":
        setDemo((current) => (current ? cancelDemo(current) : null));
        setNotice("已停止模拟");
        break;
      case "quit":
        exit();
        break;
    }
  }
  function action(id: string | undefined) {
    if (!id) return;
    if (id.startsWith("command:")) {
      const command = commands.find((item) => item.id === id.slice(8));
      if (command) runCommand(command.id);
    } else if (id.startsWith("page:")) {
      const target = navigation.find((item) => item.id === id.slice(5));
      if (target) go(target.id);
    } else if (id.startsWith("fact:")) {
      setSelectedId(id.slice(5));
      setSourceOpen(false);
      setFocus("content");
      setNotice("");
    } else if (id.startsWith("theme:")) {
      const item = themes.find((item) => item.id === id.slice(6));
      if (item) setTheme(item.id);
    } else if (id === "source") setSourceOpen(true);
    else if (id.startsWith("form:")) {
      setFormId(id.slice(5));
      setFormVisible(true);
    } else if (id.startsWith("category:")) {
      const next = id.slice(9);
      if (
        next === "all" ||
        next === "personal" ||
        next === "employment" ||
        next === "project" ||
        next === "skill"
      )
        setCategory(next);
    } else if (id === "back") back();
  }
  function submit() {
    if (!input.text.trim()) return;
    const command = commands.find((item) => `/${item.id}` === input.text.trim());
    if (command) {
      setHistory((current) => recordInput(current, input.text));
      setInput(editor());
      runCommand(command.id);
    } else
      setNotice(
        input.text.startsWith("/")
          ? "未知命令 · Ctrl+P 查看"
          : "未配置模型；输入已保留。模型设置待 P1.14 接入。",
      );
  }
  useTerminalInput(
    (text, key) => {
      if (key.ctrl && text === "p") {
        setOverlay((current) => (current ? null : "commands"));
        return;
      }
      if (key.escape) {
        back();
        return;
      }
      if (overlay) {
        if (key.upArrow || key.downArrow || key.tab)
          locate(index + (key.upArrow || key.shift ? -1 : 1));
        else if (key.return) action(lines[index]?.action);
        return;
      }
      if (key.ctrl && text === "x") {
        runCommand("cancel");
        return;
      }
      if (key.tab) {
        const suggestions = input.text.startsWith("/") ? matchingCommands(input.text) : [];
        if (
          focus === "input" &&
          !key.shift &&
          suggestions.length &&
          !commands.some((item) => `/${item.id}` === input.text)
        ) {
          setInput(editor(`/${suggestions[0]?.id}`));
          return;
        }
        const order: Focus[] = ["navigation", "content", "input"];
        setFocus(order[(order.indexOf(focus) + (key.shift ? 2 : 1)) % 3] ?? "input");
        return;
      }
      if (focus === "input") {
        if (key.upArrow || key.downArrow) {
          const result = navigateInput(input, history, key.upArrow ? -1 : 1);
          if (result.kind === "boundary") {
            if (key.upArrow) setFocus("content");
          } else {
            setInput(result.value.editor);
            setHistory(result.value.history);
            setInputTop(undefined);
          }
        } else if (key.ctrl && text === "s") submit();
        else {
          setInput((current) => editKey(current, text, key));
          setInputTop(undefined);
        }
        return;
      }
      if (focus === "navigation") {
        if (key.leftArrow || key.rightArrow)
          setNavIndex((navIndex + (key.leftArrow ? nav.length - 1 : 1)) % nav.length);
        else if (key.return) {
          const target = nav[navIndex];
          if (target?.id === "more") setOverlay("more");
          else action(`page:${target?.id}`);
        } else if (key.downArrow) setFocus("content");
        return;
      }
      if (key.return) action(lines[index]?.action);
      else if (key.upArrow || key.downArrow || key.pageUp || key.pageDown || key.home || key.end) {
        const next = key.home
          ? 0
          : key.end
            ? lines.length - 1
            : index +
              (key.upArrow
                ? -1
                : key.downArrow
                  ? 1
                  : key.pageUp
                    ? -layout.content.height
                    : layout.content.height);
        if (next < 0) setFocus("navigation");
        else if (next >= lines.length) setFocus("input");
        else locate(next);
      }
    },
    (text) => {
      if (!overlay && focus === "input") {
        setInput((value) => insertText(value, text));
        setInputTop(undefined);
      }
    },
    (Boolean(overlay) || !formVisible) && columns >= 24 && rows >= 12,
    onMouse,
  );
  function onMouse(event: MouseEvent) {
    if (!overlay && contains(layout.navigation, event.x, event.y)) {
      if (event.kind === "click") {
        const link = linkPositions(nav, layout.navigation).find((item) =>
          contains(item.rect, event.x, event.y),
        );
        if (link?.id === "more") setOverlay("more");
        else if (link) action(`page:${link.id}`);
      }
    } else if (contains(layout.content, event.x, event.y)) {
      if (event.kind === "wheel")
        locate(index, clamp(top + event.direction * 3, lines.length - layout.content.height));
      else {
        const next = top + event.y - layout.content.y;
        if (!overlay) setFocus("content");
        locate(next, top);
        action(lines[next]?.action);
      }
    } else if (!overlay && contains(layout.input, event.x, event.y)) {
      if (event.kind === "click") {
        setFocus("input");
        setFormVisible(false);
      } else {
        const view = editorView(input, layout.editor.width, layout.editor.height, inputTop);
        setInputTop(clamp(view.top + event.direction * 3, view.maxTop));
      }
    } else if (!overlay && event.kind === "click" && contains(layout.context, event.x, event.y)) {
      if (formVisible) closeForm(false);
      else back();
    } else if (event.kind === "click" && event.y === layout.footer.y)
      setOverlay((current) => (current ? null : "commands"));
  }
  const tooSmall = columns < 24 || rows < 12;
  if (tooSmall) return <Text>请放大终端至 24×12。Ctrl+C 退出。</Text>;
  return (
    <Box flexDirection="column" width={columns} height={rows} paddingX={layout.margin}>
      {layout.brandRows > 0 && (
        <Text>
          <Text {...(colors.blue ? { color: colors.blue } : {})} bold>
            DAI
          </Text>
          <Text {...(colors.cyan ? { color: colors.cyan } : {})} bold>
            JOB
          </Text>{" "}
          v0.1 · 大丈夫～
        </Text>
      )}
      <Links
        links={nav}
        rect={layout.navigation}
        selected={focus === "navigation" ? (nav[navIndex]?.id ?? page) : page}
        color={colors.blue}
      />
      <Text bold wrap="truncate">
        {fit(
          formVisible && form && !overlay
            ? `资料 / ${form.fact ? "编辑" : "新增"}${labels[form.type]} · 未保存`
            : `${context}${page !== "chat" || overlay ? " · 返回" : " / 通用"}`,
          layout.content.width,
        )}
      </Text>
      {formVisible && form && !overlay ? (
        <ProfileForm
          type={form.type}
          {...(form.fact ? { fact: form.fact } : {})}
          {...(form.fact && store.getFact(form.fact.id)
            ? { latest: store.getFact(form.fact.id)! }
            : {})}
          rect={layout.content}
          draft={form.draft}
          onChange={(draft) => {
            if (formId) setForms((current) => ({ ...current, [formId]: { ...form, draft } }));
          }}
          onClose={closeForm}
          onCommands={() => setOverlay("commands")}
          onOutsideMouse={onMouse}
          onSave={(content) => {
            try {
              const saved = store.saveManual(content, form.fact);
              setFacts(store.listFacts());
              setSelectedId(saved.id);
              setSourceOpen(false);
              closeForm(true);
              setFocus("content");
              setNotice(`已保存${labels[content.type]} · 修订 ${saved.revision} · 用户自述`);
            } catch (cause) {
              if (cause instanceof Error && cause.message.startsWith("资料已变更")) throw cause;
              throw new Error("保存失败，输入已保留；请检查数据目录或数据库", { cause });
            }
          }}
        />
      ) : (
        <Lines lines={displayed} rect={layout.content} top={top} />
      )}
      <Text>{"─".repeat(layout.input.width)}</Text>
      <Box height={layout.editor.height}>
        <Text>› </Text>
        <EditorView
          value={input}
          columns={layout.editor.width}
          rows={layout.editor.height}
          left={layout.editor.x}
          top={layout.editor.y}
          active={focus === "input" && !overlay && !formVisible}
          {...(inputTop === undefined ? {} : { viewportTop: inputTop })}
        />
      </Box>
      <Text>{"─".repeat(layout.input.width)}</Text>
      <Text wrap="truncate">
        {fit(
          overlay
            ? "Esc 返回 · ↑↓ 选择 · Enter 执行"
            : formVisible
              ? "/ 命令 · Ctrl+S 保存 · Esc 暂离"
              : focus === "input"
                ? `/ 命令 · Ctrl+S 提交${history.index === null ? " · 未配置模型" : ` · 历史 ${history.index + 1}/${history.entries.length}`}`
                : "/ 命令 · Tab 切区 · Enter 打开",
          layout.content.width,
        )}
      </Text>
    </Box>
  );
}
