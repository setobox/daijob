import { useEffect, useState } from "react";
import { Box, Text, useApp, useWindowSize } from "ink";
import type { ProfileStore } from "../features/profile/store.ts";
import type { ConfirmedFact, ProfileContent } from "../features/profile/contracts.ts";
import { describeContent, factTitle, labels } from "../features/profile/forms.ts";
import { ProfileForm } from "../features/profile/form.tsx";
import { advanceDemo, cancelDemo, createDemo, type Demo } from "../features/tasks/demo.ts";
import { commands, matchingCommands, nextRegion, type CommandId, type Region } from "./commands.ts";
import { editor, editKey, insertText, layoutText, plainText } from "./editor.ts";
import { EditorView } from "./editor-view.tsx";
import { TerminalInput, useTerminalInput } from "./input.tsx";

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

export function App({ store }: { store: ProfileStore }) {
  return (
    <TerminalInput>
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
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [commandIndex, setCommandIndex] = useState(0);
  const [demo, setDemo] = useState<Demo | null>(null);
  const [notice, setNotice] = useState("无需 Provider 即可维护资料 · Ctrl+P 打开命令面板");
  const selected = facts[selection];
  const detailId = selected?.id ?? "demo";
  const inputRows = rows < 18 ? 2 : 4;
  const bodyRows = Math.max(3, rows - inputRows - 5);
  const wide = columns >= 80;
  const listWidth = wide ? Math.floor(columns * 0.34) : columns;
  const detailWidth = wide ? columns - listWidth - 1 : columns;
  const detailText = selected
    ? `${labels[selected.content.type]} · 修订 ${selected.revision}\n${describeContent(selected.content)}\n\nID：${selected.id}\n来源：\n${selected.sources
        .map((citation) => {
          const source = store.getSource(citation.source.id, citation.source.revision);
          const origin =
            source?.origin.kind === "user-statement" ? "用户自述" : (source?.origin.kind ?? "未知");
          return `${origin} · ${citation.source.id} r${citation.source.revision} [${citation.start}, ${citation.end})\n${citation.quote}`;
        })
        .join("\n")}`
    : demo?.text ||
      "本地模拟输出：Ctrl+P → demo\n不调用模型，不写入资料。\n新增资料：Ctrl+P → 选择资料类型";
  const detailLines = layoutText(plainText(detailText), detailWidth).lines;
  const maxScroll = Math.max(0, detailLines.length - bodyRows + 1);
  const scroll = Math.min(scrolls[detailId] ?? 0, maxScroll);
  const visibleCount = bodyRows - 1;
  const visibleTop = Math.max(0, Math.min(listTop, selection, facts.length + 1 - visibleCount));
  const actualTop =
    selection >= visibleTop + visibleCount ? selection - visibleCount + 1 : visibleTop;
  const suggestions = input.text.startsWith("/") ? matchingCommands(input.text) : [];

  useEffect(() => {
    if (!demo || !["queued", "running"].includes(demo.task.state.status)) return;
    const timer = setInterval(
      () => setDemo((current) => (current ? advanceDemo(current) : null)),
      160,
    );
    return () => clearInterval(timer);
  }, [demo?.task.id, demo?.task.state.status]);

  function runCommand(id: CommandId) {
    switch (id) {
      case "personal":
      case "employment":
      case "project":
      case "skill":
        setOverlay({ kind: "form", type: id });
        break;
      case "edit":
        if (selected) {
          const fresh = store.getFact(selected.id);
          if (fresh) setOverlay({ kind: "form", type: fresh.content.type, fact: fresh });
        } else {
          setOverlay(null);
          setNotice("请先在资料列表选择一条资料");
        }
        break;
      case "demo":
        setOverlay(null);
        if (demo && ["queued", "running"].includes(demo.task.state.status)) {
          setNotice("模拟任务正在进行，可用 /cancel 取消");
          break;
        }
        setDemo(createDemo());
        setNotice("本地模拟已开始 · 选择列表的「模拟输出」查看");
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
    const command = commands.find((item) => `/${item.id}` === input.text.trim());
    if (command) {
      setInput(editor());
      runCommand(command.id);
    } else
      setNotice(
        input.text.startsWith("/")
          ? "未知命令 · Tab 补全，Ctrl+P 查看命令"
          : "文本已保留；当前尚未接入 Provider。用命令面板手动新增资料。",
      );
  }
  useTerminalInput(
    (text, key) => {
      if (key.eventType === "release" || overlay?.kind === "form") return;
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
          const back = key.upArrow || (key.tab && key.shift);
          setCommandIndex(
            (current) => (current + (back ? commands.length - 1 : 1)) % commands.length,
          );
        } else if (key.return) {
          const command = commands[commandIndex];
          if (command) runCommand(command.id);
        }
        return;
      }
      if (key.ctrl && text === "p") {
        setCommandIndex(0);
        setOverlay({ kind: "commands" });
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
          suggestions.length > 0 &&
          !commands.some((command) => `/${command.id}` === input.text)
        ) {
          setInput(editor(`/${suggestions[0]?.id}`));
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
        if (key.ctrl && text === "s") submit();
        else setInput((current) => editKey(current, text, key));
        return;
      }
      if (text === "q") {
        runCommand("quit");
        return;
      }
      if (text === "n") {
        setCommandIndex(0);
        setOverlay({ kind: "commands" });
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
      if (region === "list") {
        if (key.return) {
          setRegion("detail");
          return;
        }
        const next = key.home
          ? 0
          : key.end
            ? facts.length
            : Math.max(
                0,
                Math.min(
                  facts.length,
                  selection +
                    (key.upArrow
                      ? -1
                      : key.downArrow
                        ? 1
                        : key.pageDown
                          ? visibleCount
                          : key.pageUp
                            ? -visibleCount
                            : 0),
                ),
              );
        setSelection(next);
        setListTop(
          Math.max(
            0,
            next < actualTop
              ? next
              : next >= actualTop + visibleCount
                ? next - visibleCount + 1
                : actualTop,
          ),
        );
      } else {
        const next = key.home
          ? 0
          : key.end
            ? maxScroll
            : Math.max(
                0,
                Math.min(
                  maxScroll,
                  scroll +
                    (key.upArrow
                      ? -1
                      : key.downArrow
                        ? 1
                        : key.pageDown
                          ? visibleCount
                          : key.pageUp
                            ? -visibleCount
                            : 0),
                ),
              );
        setScrolls((current) => ({ ...current, [detailId]: next }));
      }
    },
    (text) => {
      if (!overlay && region === "input") setInput((current) => insertText(current, text));
    },
    overlay?.kind !== "form" && columns >= 24 && rows >= 12,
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
            setSelection(nextFacts.findIndex((item) => item.id === fact.id));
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
  if (overlay?.kind === "commands") {
    const start = Math.max(0, commandIndex - (rows - 5));
    return (
      <Box flexDirection="column" width={columns} height={rows}>
        <Text bold>命令面板</Text>
        <Text wrap="truncate">↑/↓ 或 Tab 选择 · Enter 执行 · Esc 返回</Text>
        {commands.slice(start, start + rows - 3).map((command) => (
          <Text
            key={command.id}
            wrap="truncate"
            {...(commands[commandIndex]?.id === command.id ? { color: "cyan" } : {})}
          >
            {commands[commandIndex]?.id === command.id ? "▶ " : "  "}/{command.id}　{command.label}
          </Text>
        ))}
      </Box>
    );
  }
  if (overlay?.kind === "help")
    return (
      <Box flexDirection="column" width={columns} height={rows}>
        <Text bold>快捷键</Text>
        <Text wrap="truncate">Tab / Shift+Tab：切换区域</Text>
        <Text wrap="truncate">列表 ↑/↓ 选择，Enter 详情</Text>
        <Text wrap="truncate">详情 ↑/↓、PgUp/PgDn 滚动</Text>
        <Text wrap="truncate">Enter 换行，Ctrl+S 提交</Text>
        <Text wrap="truncate">Ctrl+A/E 行首尾，U/K 删除</Text>
        <Text wrap="truncate">Ctrl+P 命令，Ctrl+X 取消</Text>
        <Text wrap="truncate">n 新增、e 编辑、d 模拟</Text>
        <Text wrap="truncate">Ctrl+C 退出，Esc 关闭帮助</Text>
      </Box>
    );

  return (
    <Box flexDirection="column" width={columns} height={rows}>
      <Text bold wrap="truncate">
        DAIJOB · 本地资料 · 焦点：
        {region === "list" ? "列表" : region === "detail" ? "详情" : "输入"}
      </Text>
      <Box height={bodyRows} flexDirection="row">
        {(wide || region === "list") && (
          <Box width={listWidth} flexDirection="column" aria-role="list">
            <Text bold>资料 ({facts.length})</Text>
            {[
              ...facts.map((fact) => factTitle(fact.content)),
              `模拟输出 · ${demo ? statusLabels[demo.task.state.status] : "未开始"}`,
            ]
              .slice(actualTop, actualTop + visibleCount)
              .map((title, i) => (
                <Text
                  key={facts[actualTop + i]?.id ?? "demo"}
                  wrap="truncate"
                  {...(actualTop + i === selection ? { color: "cyan" } : {})}
                >
                  {actualTop + i === selection ? "▶ " : "  "}
                  {plainText(title).replaceAll("\n", " ")}
                </Text>
              ))}
          </Box>
        )}
        {wide && (
          <Box width={1}>
            <Text>│</Text>
          </Box>
        )}
        {(wide || region !== "list") && (
          <Box width={detailWidth} flexDirection="column">
            <Text bold wrap="truncate">
              详情 · 行 {scroll + 1}/{detailLines.length} · {selected ? "e 编辑" : "模拟"}
            </Text>
            <Text>{detailLines.slice(scroll, scroll + visibleCount).join("\n")}</Text>
          </Box>
        )}
      </Box>
      <Text {...(region === "input" ? { color: "cyan" } : {})} wrap="truncate">
        输入 · Enter 换行 · Ctrl+S 提交 · Tab 补全或切区
      </Text>
      <EditorView
        value={input}
        columns={columns}
        rows={inputRows}
        top={bodyRows + 2}
        active={region === "input"}
      />
      <Text wrap="truncate">
        {suggestions.length ? suggestions.map((command) => `/${command.id}`).join("  ") : " "}
      </Text>
      <Text wrap="truncate">
        {demo ? `模拟${statusLabels[demo.task.state.status]} · ` : ""}
        {notice}
      </Text>
      <Text dimColor wrap="truncate">
        Tab 切区 · Ctrl+P 命令 · Ctrl+X 取消 · Ctrl+C 退出
      </Text>
    </Box>
  );
}
