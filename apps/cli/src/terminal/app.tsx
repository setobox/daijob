import { useEffect, useState, type ReactNode } from "react";
import { Box, Text, useApp, useWindowSize } from "ink";
import type { ProfileStore } from "../features/profile/store.ts";
import type { ConfirmedFact, ProfileContent } from "../features/profile/contracts.ts";
import { describeContent, factTitle, labels } from "../features/profile/forms.ts";
import { ProfileForm } from "../features/profile/form.tsx";
import { advanceDemo, cancelDemo, createDemo, type Demo } from "../features/tasks/demo.ts";
import { commands, matchingCommands, nextRegion, type CommandId, type Region } from "./commands.ts";
import { editor, editorView, editKey, insertText, layoutText, plainText } from "./editor.ts";
import { EditorView } from "./editor-view.tsx";
import { TerminalInput, useTerminalInput } from "./input.tsx";
import { adjacentRegion, emptyHistory, navigateInput, recordInput } from "./navigation.ts";
import { contains, workspaceLayout, type Rect } from "./layout.ts";
import type { MouseEvent, MouseSource } from "./mouse.ts";

type Overlay =
  | { kind: "commands" }
  | { kind: "help" }
  | { kind: "form"; type: ProfileContent["type"]; fact?: ConfirmedFact };
const statusLabels: Record<string, string> = {
  queued: "等待",
  running: "进行中",
  succeeded: "完成",
  cancelled: "已取消",
};
const regionLabels: Record<Region, string> = { list: "列表", detail: "详情", input: "输入" };
const clamp = (value: number, max: number) => Math.max(0, Math.min(Math.max(0, max), value));

function Panel({
  rect,
  active,
  title,
  children,
}: {
  rect: Rect;
  active: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <Box
      width={rect.width}
      height={rect.height}
      flexDirection="column"
      borderStyle="single"
      borderColor={active ? "cyan" : "gray"}
    >
      <Text bold={active} wrap="truncate">
        {active ? "▶ 当前 · " : ""}
        {title}
      </Text>
      {children}
    </Box>
  );
}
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
  const [region, setRegion] = useState<Region>("list");
  const [selection, setSelection] = useState(0);
  const [listTop, setListTop] = useState(0);
  const [scrolls, setScrolls] = useState<Record<string, number>>({});
  const [input, setInput] = useState(editor());
  const [history, setHistory] = useState(emptyHistory);
  const [inputTop, setInputTop] = useState<number | undefined>();
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [commandIndex, setCommandIndex] = useState(0);
  const [commandTop, setCommandTop] = useState(0);
  const [demo, setDemo] = useState<Demo | null>(null);
  const [notice, setNotice] = useState("无需 Provider 即可维护资料 · Ctrl+P 命令面板");
  const layout = workspaceLayout(columns, rows);
  const selected = facts[selection];
  const detailId = selected?.id ?? "demo";
  const detailText = selected
    ? `${labels[selected.content.type]} · 修订 ${selected.revision}\n${describeContent(selected.content)}\n\nID：${selected.id}\n来源：\n${selected.sources
        .map((citation) => {
          const source = store.getSource(citation.source.id, citation.source.revision);
          const origin =
            source?.origin.kind === "user-statement" ? "用户自述" : (source?.origin.kind ?? "未知");
          return `${origin} · ${citation.source.id} r${citation.source.revision} [${citation.start}, ${citation.end})\n${citation.quote}`;
        })
        .join("\n")}`
    : demo?.text || "本地模拟：Ctrl+P → demo\n不调用模型，不写入资料。\n鼠标滚轮可直接滚动详情。";
  const detailLines = layoutText(plainText(detailText), layout.detailContent.width).lines;
  const maxScroll = Math.max(0, detailLines.length - layout.detailContent.height);
  const scroll = clamp(scrolls[detailId] ?? 0, maxScroll);
  const visibleCount = layout.listContent.height;
  const actualTop = clamp(listTop, facts.length + 1 - visibleCount);
  const suggestions = input.text.startsWith("/") ? matchingCommands(input.text) : [];
  const commandCount = Math.max(1, rows - 5);
  const visibleCommandTop = clamp(commandTop, commands.length - commandCount);

  useEffect(() => {
    if (!demo || !["queued", "running"].includes(demo.task.state.status)) return;
    const timer = setInterval(
      () => setDemo((current) => (current ? advanceDemo(current) : null)),
      160,
    );
    return () => clearInterval(timer);
  }, [demo?.task.id, demo?.task.state.status]);

  function openCommands() {
    setCommandIndex(0);
    setCommandTop(0);
    setOverlay({ kind: "commands" });
  }
  function runCommand(id: CommandId) {
    switch (id) {
      case "personal":
      case "employment":
      case "project":
      case "skill":
        setOverlay({ kind: "form", type: id });
        break;
      case "edit": {
        const fresh = selected && store.getFact(selected.id);
        if (fresh) setOverlay({ kind: "form", type: fresh.content.type, fact: fresh });
        else {
          setOverlay(null);
          setNotice("请先在资料列表选择一条资料");
        }
        break;
      }
      case "demo":
        setOverlay(null);
        if (demo && ["queued", "running"].includes(demo.task.state.status)) {
          setNotice("模拟任务正在进行，可用 /cancel 取消");
          break;
        }
        setDemo(createDemo());
        setNotice("本地模拟已开始 · 选择「模拟输出」查看");
        break;
      case "cancel":
        setOverlay(null);
        setDemo((current) => (current ? cancelDemo(current) : null));
        setNotice("取消已处理；模拟内容不会写入资料");
        break;
      case "help":
        setOverlay({ kind: "help" });
        break;
      case "quit":
        exit();
        break;
    }
  }
  function submit() {
    setHistory((current) => recordInput(current, input.text));
    const command = commands.find((item) => `/${item.id}` === input.text.trim());
    if (command) {
      setInput(editor());
      runCommand(command.id);
    } else
      setNotice(
        input.text.startsWith("/")
          ? "未知命令 · Tab 补全，Ctrl+P 查看命令"
          : "文本已保留；尚未接入 Provider。可手动新增资料。",
      );
  }
  function scrollDetail(next: number) {
    setScrolls((current) => ({ ...current, [detailId]: clamp(next, maxScroll) }));
  }
  function onMouse(event: MouseEvent) {
    if (overlay?.kind === "help") {
      if (event.kind === "click" && event.y === rows - 2) setOverlay(null);
      return;
    }
    if (overlay?.kind === "commands") {
      if (event.kind === "wheel")
        setCommandTop(
          clamp(visibleCommandTop + event.direction * 3, commands.length - commandCount),
        );
      else {
        const index = visibleCommandTop + event.y - 3;
        if (event.y >= 3 && event.y < 3 + commandCount && event.x > 0 && event.x < columns - 1) {
          const command = commands[index];
          if (command) runCommand(command.id);
        }
      }
      return;
    }
    if (overlay) return;
    if (!layout.wide && event.kind === "click") {
      if (contains(layout.listTab, event.x, event.y)) {
        setRegion("list");
        return;
      }
      if (contains(layout.detailTab, event.x, event.y)) {
        setRegion("detail");
        return;
      }
    }
    if (contains(layout.input, event.x, event.y)) {
      if (event.kind === "click") setRegion("input");
      else {
        const view = editorView(input, layout.editor.width, layout.editor.height, inputTop);
        setInputTop(clamp(view.top + event.direction * 3, view.maxTop));
      }
    } else if ((layout.wide || region === "list") && contains(layout.list, event.x, event.y)) {
      if (event.kind === "wheel")
        setListTop(clamp(actualTop + event.direction * 3, facts.length + 1 - visibleCount));
      else {
        setRegion("list");
        const index = actualTop + event.y - layout.listContent.y;
        if (contains(layout.listContent, event.x, event.y) && index <= facts.length)
          setSelection(index);
      }
    } else if (contains(layout.detail, event.x, event.y)) {
      if (event.kind === "click") setRegion("detail");
      else scrollDetail(scroll + event.direction * 3);
    }
  }
  useTerminalInput(
    (text, key) => {
      if (overlay) {
        if (key.escape || (key.ctrl && text === "p")) {
          setOverlay(null);
          return;
        }
        if (overlay.kind === "help") {
          if (key.return) setOverlay(null);
          return;
        }
        if (key.upArrow || key.downArrow || key.tab) {
          const next =
            (commandIndex + (key.upArrow || (key.tab && key.shift) ? commands.length - 1 : 1)) %
            commands.length;
          setCommandIndex(next);
          setCommandTop(
            next < visibleCommandTop
              ? next
              : next >= visibleCommandTop + commandCount
                ? next - commandCount + 1
                : visibleCommandTop,
          );
        } else if (key.return) {
          const command = commands[commandIndex];
          if (command) runCommand(command.id);
        }
        return;
      }
      if (key.ctrl && text === "p") {
        openCommands();
        return;
      }
      if (key.ctrl && text === "x") {
        runCommand("cancel");
        return;
      }
      if (key.tab) {
        if (
          region === "input" &&
          !key.shift &&
          suggestions.length &&
          !commands.some((command) => `/${command.id}` === input.text)
        ) {
          setInput(editor(`/${suggestions[0]?.id}`));
          setInputTop(undefined);
          return;
        }
        setRegion((current) => nextRegion(current, key.shift));
        return;
      }
      if (key.escape) {
        setRegion("list");
        return;
      }
      if (region === "input") {
        if (key.upArrow || key.downArrow) {
          const direction = key.upArrow ? -1 : 1;
          const result = navigateInput(input, history, direction);
          if (result.kind === "boundary") setRegion(adjacentRegion(region, direction));
          else {
            setInput(result.value.editor);
            setHistory(result.value.history);
            setInputTop(undefined);
          }
        } else {
          setInputTop(undefined);
          if (key.ctrl && text === "s") submit();
          else setInput((current) => editKey(current, text, key));
        }
        return;
      }
      if (text === "q") {
        runCommand("quit");
        return;
      }
      if (text === "n") {
        openCommands();
        return;
      }
      if (text === "e") {
        runCommand("edit");
        return;
      }
      if (text === "d") {
        runCommand("demo");
        return;
      }
      if (layout.wide && region === "list" && key.rightArrow) {
        setRegion("detail");
        return;
      }
      if (layout.wide && region === "detail" && key.leftArrow) {
        setRegion("list");
        return;
      }
      if (region === "list") {
        if (key.return) {
          setRegion("detail");
          return;
        }
        if (key.upArrow || key.downArrow || key.pageUp || key.pageDown || key.home || key.end) {
          const next = key.home
            ? 0
            : key.end
              ? facts.length
              : clamp(
                  selection +
                    (key.upArrow
                      ? -1
                      : key.downArrow
                        ? 1
                        : key.pageUp
                          ? -visibleCount
                          : visibleCount),
                  facts.length,
                );
          if (next === selection && (key.upArrow || key.downArrow))
            setRegion(adjacentRegion(region, key.upArrow ? -1 : 1));
          else setSelection(next);
          setListTop(
            next < actualTop
              ? next
              : next >= actualTop + visibleCount
                ? next - visibleCount + 1
                : actualTop,
          );
        }
      } else {
        const next = key.home
          ? 0
          : key.end
            ? maxScroll
            : clamp(
                scroll +
                  (key.upArrow
                    ? -1
                    : key.downArrow
                      ? 1
                      : key.pageDown
                        ? layout.detailContent.height
                        : key.pageUp
                          ? -layout.detailContent.height
                          : 0),
                maxScroll,
              );
        if (next === scroll && (key.upArrow || key.downArrow))
          setRegion(adjacentRegion(region, key.upArrow ? -1 : 1));
        else scrollDetail(next);
      }
    },
    (text) => {
      if (!overlay && region === "input") {
        setInput((current) => insertText(current, text));
        setInputTop(undefined);
      }
    },
    overlay?.kind !== "form" && columns >= 24 && rows >= 12,
    onMouse,
  );

  if (overlay?.kind === "form")
    return (
      <ProfileForm
        type={overlay.type}
        {...(overlay.fact ? { fact: overlay.fact } : {})}
        columns={columns}
        rows={rows}
        onClose={() => setOverlay(null)}
        onSave={(content) => {
          try {
            const fact = store.saveManual(content, overlay.fact);
            const nextFacts = store.listFacts();
            setFacts(nextFacts);
            const next = nextFacts.findIndex((item) => item.id === fact.id);
            setSelection(next);
            setListTop(clamp(next - visibleCount + 1, nextFacts.length + 1 - visibleCount));
            setOverlay(null);
            setNotice(`已保存${labels[content.type]} · 修订 ${fact.revision} · 来源：用户自述`);
          } catch (cause) {
            if (cause instanceof Error && cause.message.startsWith("资料已变更")) throw cause;
            throw new Error("保存失败，输入已保留；请检查数据目录或数据库", { cause });
          }
        }}
      />
    );
  if (columns < 24 || rows < 12) return <Text>请放大终端至 24×12。Ctrl+C 退出。</Text>;
  if (overlay?.kind === "commands")
    return (
      <Box
        width={columns}
        height={rows}
        flexDirection="column"
        borderStyle="single"
        borderColor="cyan"
      >
        <Text bold>▶ 当前 · 命令面板</Text>
        <Text wrap="truncate">↑/↓ 选择 · 点击/Enter 执行</Text>
        {commands.slice(visibleCommandTop, visibleCommandTop + commandCount).map((command) => (
          <Text key={command.id} wrap="truncate">
            {commands[commandIndex]?.id === command.id ? "▶ " : "  "}/{command.id} {command.label}
          </Text>
        ))}
      </Box>
    );
  if (overlay?.kind === "help")
    return (
      <Box
        width={columns}
        height={rows}
        flexDirection="column"
        borderStyle="single"
        borderColor="cyan"
      >
        <Text bold>▶ 当前 · 快捷键</Text>
        <Text wrap="truncate">↑/↓ 区域内移动，边界切区</Text>
        <Text wrap="truncate">←/→ 切换并排列表与详情</Text>
        <Text wrap="truncate">输入：逻辑行 → 历史 → 区域</Text>
        <Text wrap="truncate">点击聚焦，滚轮就地滚动</Text>
        <Text wrap="truncate">Enter 换行，Ctrl+S 提交</Text>
        <Text wrap="truncate">Tab 切区或补全，Ctrl+P 命令</Text>
        <Text wrap="truncate">Ctrl+X 取消，Ctrl+C 退出</Text>
        <Box flexGrow={1} />
        <Text>关闭帮助（点击 / Esc）</Text>
      </Box>
    );
  const titles = [
    ...facts.map((fact) => factTitle(fact.content)),
    `模拟输出 · ${demo ? statusLabels[demo.task.state.status] : "未开始"}`,
  ];
  return (
    <Box flexDirection="column" width={columns} height={rows}>
      {layout.wide ? (
        <Text bold wrap="truncate">
          DAIJOB · 本地资料 · 焦点：{regionLabels[region]}
        </Text>
      ) : (
        <Box height={1}>
          <Box width={8}>
            <Text>[列表]</Text>
          </Box>
          <Box width={8}>
            <Text>[详情]</Text>
          </Box>
          <Text wrap="truncate">{regionLabels[region]}</Text>
        </Box>
      )}
      <Box height={layout.list.height}>
        {(layout.wide || region === "list") && (
          <Panel rect={layout.list} active={region === "list"} title={`资料 (${facts.length})`}>
            {titles.slice(actualTop, actualTop + visibleCount).map((title, i) => (
              <Text key={facts[actualTop + i]?.id ?? "demo"} wrap="truncate">
                {actualTop + i === selection ? "▶ " : "  "}
                {plainText(title).replaceAll("\n", " ")}
              </Text>
            ))}
          </Panel>
        )}
        {(layout.wide || region !== "list") && (
          <Panel
            rect={layout.detail}
            active={region === "detail"}
            title={`详情 · 行 ${scroll + 1}/${detailLines.length}`}
          >
            <Text>
              {detailLines.slice(scroll, scroll + layout.detailContent.height).join("\n")}
            </Text>
          </Panel>
        )}
      </Box>
      <Panel
        rect={layout.input}
        active={region === "input"}
        title={`输入 · Enter 换行 · Ctrl+S 提交${history.index === null ? "" : ` · 历史 ${history.index + 1}/${history.entries.length}`}`}
      >
        <EditorView
          value={input}
          columns={layout.editor.width}
          rows={layout.editor.height}
          left={layout.editor.x}
          top={layout.editor.y}
          active={region === "input"}
          {...(inputTop === undefined ? {} : { viewportTop: inputTop })}
        />
        <Text wrap="truncate">
          {suggestions.map((command) => `/${command.id}`).join(" ") || " "}
        </Text>
      </Panel>
      <Text wrap="truncate">
        {demo ? `模拟${statusLabels[demo.task.state.status]} · ` : ""}
        {notice}
      </Text>
      <Text dimColor wrap="truncate">
        {region === "input"
          ? "↑/↓ 行→历史→区域"
          : region === "detail"
            ? "↑/↓ 滚动，边界切区"
            : "↑/↓ 选择，边界切区"}{" "}
        · 点击聚焦 · Ctrl+P 命令
      </Text>
    </Box>
  );
}
