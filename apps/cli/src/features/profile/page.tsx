import { randomUUID } from "node:crypto";
import { useImperativeHandle, useState, useSyncExternalStore, type Ref } from "react";
import { Box, Text } from "ink";
import stringWidth from "string-width";
import { ProfileEditing, type ProfileRecord } from "@daijob/core";
import {
  displayField,
  personalNames,
  personalNamesLabels,
  periodText,
  profileDraftTitle,
  profileFields,
  profileTypeLabels,
  type ProfileField,
} from "@daijob/core";
import type { ProfileType } from "@daijob/core";
import { editor, type Editor } from "@daijob/core";
import {
  editorView,
  plainText,
  editKey,
  insertText,
  layoutText,
  selectedText,
} from "../../terminal/editor.ts";
import { EditorView } from "../../terminal/editor-view.tsx";
import { useTerminalInput, usePointer } from "../../terminal/input.tsx";
import { useColors } from "../../terminal/surface.tsx";
import type { Line } from "../../terminal/surface.tsx";
import { clamp, contains, fit, type Rect } from "../../terminal/layout.ts";
import { cursorAt } from "../../terminal/message.ts";
import type { MouseEvent } from "../../terminal/mouse.ts";
import type { ProfileStore } from "@daijob/core";
import { describeContent } from "@daijob/core";

export type ProfileView = {
  detailId?: string;
  selected: string;
  top: number;
  expanded: Set<string>;
  home?: { selected: string; top: number };
  secondary: boolean;
  archives: boolean;
  sources: boolean;
  reveal?: boolean;
};
export const createProfileView = (): ProfileView => ({
  selected: "personal/name",
  top: 0,
  expanded: new Set(),
  secondary: false,
  archives: false,
  sources: false,
});
export type ProfilePageHandle = {
  onMouse: (event: MouseEvent) => void;
  open: (type: ProfileType, id?: string, field?: string) => void;
  back: () => boolean;
  blur: () => boolean;
};
type Editing = {
  id: string;
  field: ProfileField;
  itemId?: string;
  skills?: boolean;
  value: Editor;
};
type Row = {
  key: string;
  text: string;
  action?: () => void;
  edit?: Editing;
  editorRow?: number;
  prefix?: string;
  suffix?: { x: number; action: () => void };
};

export function ProfilePage({
  ref,
  editing,
  store,
  view,
  rect,
  active,
  banners,
  onAction,
  onOutsideMouse,
  onNavigate,
  onCommands,
  onChat,
  onBack,
  onSelected,
}: {
  ref?: Ref<ProfilePageHandle>;
  editing: ProfileEditing;
  store: ProfileStore;
  view: ProfileView;
  rect: Rect;
  active: boolean;
  onOutsideMouse: (event: MouseEvent) => void;
  onNavigate: (direction: -1 | 1) => void;
  onCommands: () => void;
  onChat: () => void;
  onBack: () => void;
  onSelected: (id: string | null) => void;
  banners: Line[];
  onAction: (id: string | undefined) => void;
}) {
  useSyncExternalStore(editing.subscribe, editing.getSnapshot);
  const [, rerender] = useState(0);
  const [input, setInput] = useState<Editing | null>(null);
  const colors = useColors();
  const pointer = usePointer();
  const redraw = () => rerender((value) => value + 1);
  const blur = () => {
    const saved = editing.flush();
    setInput(null);
    return saved;
  };
  const record = view.detailId ? editing.get(view.detailId) : undefined;
  const detail = record && (!record.deleted || view.secondary) ? record : undefined;
  function back(): boolean {
    blur();
    if (view.secondary) {
      view.secondary = false;
      if (editing.get(view.detailId ?? "")?.draft.type === "skill") {
        delete view.detailId;
        view.selected = "skills";
        view.top = view.home?.top ?? 0;
        delete view.home;
        onSelected(null);
      }
      redraw();
      return true;
    }
    if (view.detailId) {
      delete view.detailId;
      view.selected = view.home?.selected ?? view.selected;
      view.top = view.home?.top ?? 0;
      delete view.home;
      onSelected(null);
      redraw();
      return true;
    }
    if (view.archives || view.sources) {
      view.archives = false;
      view.sources = false;
      view.top = view.home?.top ?? 0;
      view.selected = view.home?.selected ?? "personal/name";
      redraw();
      return true;
    }
    return false;
  }
  function enter(id: string) {
    blur();
    view.home = { selected: view.selected, top: view.top };
    view.detailId = id;
    view.secondary = false;
    view.top = 0;
    view.selected = `field/${id}/${profileFields[editing.get(id)!.draft.type][0]!.key}`;
    onSelected(id);
    redraw();
  }
  function select(id: string, field: ProfileField, itemId?: string) {
    blur();
    const draft = editing.get(id)!.draft;
    view.selected = itemId ? `item/${id}/${field.key}/${itemId}` : `field/${id}/${field.key}`;
    onSelected(id);
    if (field.kind === "boolean") {
      const current = draft.fields[field.key];
      const value = current === "yes" ? "no" : current === "no" ? "" : "yes";
      editing.editFields(id, {
        [field.key]: value,
        ...(field.key === "current" && value === "yes" ? { end: "" } : {}),
      });
      editing.flush();
      redraw();
      return;
    }
    setInput({
      id,
      field,
      ...(itemId ? { itemId } : {}),
      value: editor(
        itemId
          ? (draft.items[field.key]?.find((item) => item.id === itemId)?.text ?? "")
          : (draft.fields[field.key] ?? ""),
      ),
    });
  }
  function selectSkills() {
    blur();
    const id = editing.skillSection();
    view.selected = "skills";
    view.reveal = true;
    onSelected(id);
    setInput({
      id,
      field: profileFields.skill[0]!,
      skills: true,
      value: editor(editing.skillsText()),
    });
  }
  function open(type: ProfileType, id?: string, field?: string) {
    blur();
    view.archives = false;
    view.sources = false;
    if (type === "skill") {
      delete view.detailId;
      view.secondary = false;
      selectSkills();
      redraw();
      return;
    }
    const target =
      id ?? (type === "personal" ? editing.personal(field ?? "name") : editing.add(type));
    if (!["personal", "skill", "certificate"].includes(type)) enter(target);
    else {
      delete view.detailId;
      view.secondary = false;
    }
    select(target, profileFields[type][0]!);
    redraw();
  }
  function update(next: Editor) {
    if (!input) return;
    if (next.text === input.value.text) {
      setInput({ ...input, value: next });
      return;
    }
    const draft = editing.get(input.id)!.draft;
    if (input.skills) editing.editSkills(input.id, next.text);
    else if (input.itemId) {
      const items = draft.items[input.field.key] ?? [];
      const old = items.find((item) => item.id === input.itemId);
      const updated = { ...(old ?? { id: input.itemId }), text: next.text };
      editing.editItems(
        input.id,
        input.field.key,
        old
          ? items.map((item) => (item.id === input.itemId ? updated : item))
          : [...items, updated],
        input.itemId,
      );
    } else editing.editFields(input.id, { [input.field.key]: next.text });
    setInput({ ...input, value: next });
  }
  const rows: Row[] = [];
  const addText = (key: string, text: string, action?: () => void) => {
    layoutText(plainText(text), rect.width - 2).lines.forEach((line) =>
      rows.push({ key, text: line || " ", ...(action ? { action } : {}) }),
    );
  };
  const height = Math.max(1, rect.height - 1);
  const blankValue = (prefix: string) =>
    "_".repeat(Math.min(8, Math.max(1, rect.width - 2 - stringWidth(prefix))));
  function addInput(key: string, prefix: string, current: Editing, action: () => void) {
    const padded = `› ${prefix}`;
    const columns = Math.max(1, rect.width - stringWidth(padded));
    const count = Math.max(
      1,
      Math.min(height, layoutText(current.value.text, columns).lines.length),
    );
    for (let row = 0; row < count; row++)
      rows.push({ key, text: "", prefix: padded, action, edit: current, editorRow: row });
  }
  function addField(entry: ProfileRecord, field: ProfileField, label = field.label) {
    const id = entry.draft.id;
    const key = `field/${id}/${field.key}`;
    const current =
      input?.id === id && input.field.key === field.key && !input.itemId ? input : undefined;
    if (current) addInput(key, `${label}：`, current, () => select(id, field));
    else
      addText(
        key,
        `${label}：${!entry.draft.fields[field.key] ? blankValue(`${label}：`) : displayField(field, entry.draft.fields[field.key])}`,
        () => select(id, field),
      );
  }
  function addItems(entry: ProfileRecord, field: ProfileField) {
    addText(`heading/${entry.draft.id}/${field.key}`, field.label);
    const items = entry.draft.items[field.key] ?? [];
    const nonempty = items.filter((item) => item.text.trim() || input?.itemId === item.id);
    const placeholder = `blank/${entry.draft.id}/${field.key}/${items.length}`;
    const all = nonempty.at(-1)?.text.trim()
      ? [...nonempty, { id: placeholder, text: "" }]
      : nonempty.length
        ? nonempty
        : [{ id: placeholder, text: "" }];
    all.forEach((item, index) => {
      const key = `item/${entry.draft.id}/${field.key}/${item.id}`;
      const current = input?.id === entry.draft.id && input.itemId === item.id ? input : undefined;
      const attribution =
        item.attribution === "team"
          ? "（团队成果）"
          : item.attribution === "personal"
            ? "（本人贡献）"
            : "";
      if (current)
        addInput(key, `${index + 1}. ${attribution}`, current, () =>
          select(entry.draft.id, field, item.id),
        );
      else
        addText(
          key,
          `${index + 1}. ${attribution}${item.text || blankValue(`${index + 1}. ${attribution}`)}`,
          () => select(entry.draft.id, field, item.id),
        );
      if (item.text.trim())
        addText(`delete-item/${item.id}`, `删除第 ${index + 1} 条`, () => {
          blur();
          editing.editItems(
            entry.draft.id,
            field.key,
            items.filter((existing) => existing.id !== item.id),
            randomUUID(),
          );
          editing.flush();
          redraw();
        });
    });
  }
  function addStatus(entry: ProfileRecord) {
    if (
      entry.status === "error" &&
      store.getFact(entry.draft.id)?.revision !== entry.fact?.revision
    )
      addText(`latest/${entry.draft.id}`, "采用最新修订（本地修改可撤销）", () => {
        setInput(null);
        editing.useLatest(entry.draft.id);
        redraw();
      });
  }
  const entries = editing.list();
  if (input) {
    const current = editing.get(input.id);
    if (current?.deleted) entries.push(current);
  }
  for (const banner of banners)
    addText(
      `banner/${banner.action ?? banner.text}`,
      banner.text,
      banner.action
        ? () => {
            blur();
            onAction(banner.action);
          }
        : undefined,
    );
  if ((view.archives || view.sources) && !detail) {
    addText("back", "返回资料", () => {
      back();
    });
    addText(
      "archives-heading",
      view.archives ? "已归档资料 · 恢复会追加新修订" : "来源与历史 · 选择资料",
    );
    for (const entry of store
      .listFacts()
      .filter((fact) => (view.archives ? fact.status === "archived" : fact.status === "active"))) {
      const archived = editing.get(entry.id);
      if (!archived) continue;
      if (view.archives)
        addText(`recover/${entry.id}`, `恢复：${profileDraftTitle(archived.draft)}`, () => {
          blur();
          editing.recover(entry.id);
          redraw();
        });
      addText(
        `source/${entry.id}`,
        `${profileDraftTitle(archived.draft)}${archived.draft.type === "personal" ? `：${archived.draft.fields.value ?? ""}` : ""}`,
        () => {
          enter(entry.id);
          view.secondary = true;
          redraw();
        },
      );
    }
  } else if (detail) {
    addText("back", "返回资料", () => {
      back();
    });
    addText("title", profileDraftTitle(detail.draft));
    if (view.secondary && detail.fact) {
      for (
        let revision = store.getFact(detail.fact.id)?.revision ?? detail.fact.revision;
        revision >= 1;
        revision--
      ) {
        const fact = store.getFact(detail.fact.id, revision);
        if (!fact) continue;
        addText(
          `revision/${revision}`,
          `修订 ${revision} · ${fact.status === "active" ? "有效" : "已归档"}\n${describeContent(fact.content)}`,
        );
        for (const citation of fact.sources)
          addText(
            `source/${revision}/${citation.source.id}`,
            `来源：${store.getSource(citation.source.id, citation.source.revision)?.origin.kind ?? "未知"} · ${citation.quote}`,
          );
      }
    } else {
      for (const field of profileFields[detail.draft.type]) {
        if (field.kind === "items") addItems(detail, field);
        else addField(detail, field);
      }
      addStatus(detail);
      addText("archive", "删除整段经历（可撤销恢复）", () => {
        blur();
        if (editing.remove(detail.draft.id)) back();
      });
      if (detail.fact)
        addText("secondary", "来源与历史", () => {
          blur();
          view.secondary = true;
          view.top = 0;
          redraw();
        });
    }
  } else {
    addText("heading/personal", "基本信息");
    for (const name of personalNames) {
      const matches = entries.filter(
        (entry) => entry.draft.type === "personal" && entry.draft.fields.field === name,
      );
      if (!matches.length)
        addText(
          `personal/${name}`,
          `${personalNamesLabels[name]}：${blankValue(`${personalNamesLabels[name]}：`)}`,
          () => open("personal", undefined, name),
        );
      else {
        if (matches.length > 1)
          addText(
            `conflict/${name}`,
            `${personalNamesLabels[name]} · 冲突：${matches.length} 条，请逐条核对`,
          );
        for (const entry of matches) {
          addField(entry, profileFields.personal[0]!, personalNamesLabels[name]);
          addStatus(entry);
          if (matches.length > 1)
            addText(`remove/${entry.draft.id}`, "归档此值（可撤销）", () => {
              blur();
              editing.remove(entry.draft.id);
              redraw();
            });
        }
      }
    }
    addText("heading/skill", "专业技能", selectSkills);
    if (input?.skills) addInput("skills", "", input, selectSkills);
    else addText("skills", editing.skillsText() || "________", selectSkills);
    for (const entry of editing.skills()) addStatus(entry);
    for (const type of ["employment", "project", "education"] as const) {
      addText(`heading/${type}`, profileTypeLabels[type]);
      const sorted = entries
        .filter((entry) => entry.draft.type === type)
        .sort((a, b) => {
          const stamp = (entry: ProfileRecord) =>
            entry.draft.fields.current === "yes"
              ? "9999-12"
              : (entry.draft.fields.end?.replaceAll(".", "-") ??
                entry.draft.fields.start?.replaceAll(".", "-") ??
                "");
          return stamp(b).localeCompare(stamp(a)) || a.draft.id.localeCompare(b.draft.id);
        });
      for (const entry of sorted) {
        const draft = entry.draft;
        const summary =
          type === "education"
            ? [
                draft.fields.degree,
                draft.fields.fullTime === "yes"
                  ? "全日制"
                  : draft.fields.fullTime === "no"
                    ? "非全日制"
                    : "",
                draft.fields.major,
              ]
            : [draft.fields.role];
        const text = [profileDraftTitle(draft), ...summary.filter(Boolean), periodText(draft)].join(
          " · ",
        );
        addText(`summary/${draft.id}`, text, () => enter(draft.id));
        addText(`expand/${draft.id}`, view.expanded.has(draft.id) ? "收起履历" : "展开履历", () => {
          blur();
          if (view.expanded.has(draft.id)) view.expanded.delete(draft.id);
          else view.expanded.add(draft.id);
          redraw();
        });
        if (view.expanded.has(draft.id))
          for (const field of profileFields[type].filter((field) => field.kind === "items")) {
            addText(`preview/${draft.id}/${field.key}`, field.label);
            for (const [index, item] of (draft.items[field.key] ?? []).entries())
              addText(
                `preview/${draft.id}/${item.id}`,
                `${index + 1}. ${item.attribution === "team" ? "（团队成果）" : item.attribution === "personal" ? "（本人贡献）" : ""}${item.text}`,
              );
          }
        addStatus(entry);
      }
      addText(`add/${type}`, `+ 新增${profileTypeLabels[type]}`, () => open(type));
    }
    addText("heading/certificate", "资格证书");
    for (const entry of entries.filter((entry) => entry.draft.type === "certificate")) {
      for (const field of profileFields.certificate) addField(entry, field);
      addStatus(entry);
      addText(`remove/${entry.draft.id}`, "删除证书（可撤销）", () => {
        blur();
        editing.remove(entry.draft.id);
        redraw();
      });
    }
    addText("add/certificate", "+ 新增资格证书", () => open("certificate"));
    if (entries.some((entry) => entry.fact))
      addText("sources", "来源与历史", () => {
        blur();
        view.home = { selected: view.selected, top: view.top };
        view.sources = true;
        view.top = 0;
        view.selected = "back";
        redraw();
      });
    if (store.listFacts().some((fact) => fact.status === "archived"))
      addText("archives", "已归档资料 · 查看与恢复", () => {
        blur();
        view.home = { selected: view.selected, top: view.top };
        view.archives = true;
        view.top = 0;
        view.selected = "back";
        redraw();
      });
  }
  const statusEntry =
    entries.find((entry) => entry.status === "error") ??
    entries.find((entry) => entry.status === "saving") ??
    entries.find((entry) => entry.status === "draft" && entry.message) ??
    (input ? editing.get(input.id) : undefined);
  const failed = Boolean(editing.lastError || statusEntry?.status === "error");
  const status = failed
    ? "保存失败 · 重试"
    : statusEntry?.status === "saving"
      ? "保存中"
      : statusEntry?.status === "draft" && statusEntry.message
        ? "草稿已保存"
        : statusEntry?.message === "已清空"
          ? "已清空"
          : entries.some((entry) => entry.fact)
            ? "已保存"
            : "";
  const statusMessage =
    editing.lastError ||
    (statusEntry?.status === "error" || statusEntry?.status === "draft" ? statusEntry.message : "");
  if (statusMessage)
    addText("error", statusMessage, () => {
      editing.flush();
      redraw();
    });
  const selectedIndex = rows.findIndex((row) => row.key === view.selected);
  if (view.reveal && selectedIndex >= 0) {
    view.top =
      selectedIndex < view.top
        ? selectedIndex
        : selectedIndex >= view.top + height
          ? selectedIndex - height + 1
          : view.top;
    delete view.reveal;
  }
  if (input) {
    const first = rows.findIndex((row) => row.edit && row.key === view.selected);
    const count = rows.filter((row) => row.edit && row.key === view.selected).length;
    if (first >= 0)
      view.top =
        first < view.top
          ? first
          : first + count > view.top + height
            ? first + count - height
            : view.top;
  }
  view.top = clamp(view.top, rows.length - height);
  function navigate(direction: number) {
    blur();
    let index = selectedIndex < 0 ? 0 : selectedIndex + direction;
    while (
      index >= 0 &&
      index < rows.length &&
      (!rows[index]?.action || rows[index]?.key === view.selected)
    )
      index += Math.sign(direction);
    if (index < 0) {
      onNavigate(-1);
      return;
    }
    if (index >= rows.length) {
      onChat();
      return;
    }
    view.selected = rows[index]!.key;
    if (index < view.top) view.top = index;
    else if (index >= view.top + height) view.top = index - height + 1;
    redraw();
  }
  function onMouse(event: MouseEvent) {
    if (!contains(rect, event.x, event.y)) {
      onOutsideMouse(event);
      return;
    }
    if (event.kind === "wheel") {
      view.top = clamp(view.top + event.direction * 3, rows.length - height);
      redraw();
      return;
    }
    if (event.kind !== "click" && event.kind !== "drag") return;
    if (event.y === rect.y) {
      if (failed && event.kind === "click") editing.flush();
      return;
    }
    const row = rows[view.top + event.y - rect.y - 1];
    if (!row) return;
    if (row.edit && input) {
      const cursor = cursorAt(
        input.value,
        Math.max(1, rect.width - stringWidth(row.prefix ?? "› ")),
        event.x - rect.x - stringWidth(row.prefix ?? "› "),
        (row.editorRow ?? 0) +
          editorView(
            input.value,
            Math.max(1, rect.width - stringWidth(row.prefix ?? "› ")),
            rows.filter((entry) => entry.edit && entry.key === row.key).length,
          ).top,
      );
      setInput({
        ...input,
        value: {
          ...input.value,
          cursor,
          ...(event.kind === "drag" ? { anchor: input.value.anchor ?? input.value.cursor } : {}),
        },
      });
      return;
    }
    if (event.kind === "drag") return;
    view.selected = row.key;
    row.action?.();
    redraw();
  }
  useImperativeHandle(ref, () => ({ onMouse, open, back, blur }));
  useTerminalInput(
    (text, key) => {
      if (key.ctrl && ["z", "y"].includes(text.toLowerCase())) {
        setInput(null);
        const id = text.toLowerCase() === "y" || key.shift ? editing.redo() : editing.undo();
        if (id) {
          view.selected = editing.get(id)?.draft.type === "skill" ? "skills" : `summary/${id}`;
          view.reveal = true;
          onSelected(id);
        }
        redraw();
        return;
      }
      if (key.ctrl && text === "s") {
        editing.flush();
        redraw();
        return;
      }
      if (key.ctrl && text === "p") {
        blur();
        onCommands();
        return;
      }
      if (key.tab) {
        blur();
        onNavigate(key.shift ? -1 : 1);
        return;
      }
      if (key.escape) {
        if (input) blur();
        else if (!back()) onBack();
        return;
      }
      if (input) {
        if (key.return && !key.shift && !(key.ctrl && text === "j")) {
          if (input.skills) update(insertText(input.value, "\n"));
          else if (input.itemId) {
            const entry = editing.get(input.id)!;
            const items = entry.draft.items[input.field.key] ?? [];
            const index = items.findIndex((item) => item.id === input.itemId);
            const next =
              items[index + 1]?.id ?? `blank/${input.id}/${input.field.key}/${items.length}`;
            select(input.id, input.field, next);
          } else {
            blur();
            navigate(1);
          }
        } else
          update(
            key.ctrl && text === "j"
              ? insertText(input.value, "\n")
              : editKey(input.value, text, key),
          );
        return;
      }
      if (key.return) rows[selectedIndex]?.action?.();
      else if (key.upArrow || key.downArrow) navigate(key.upArrow ? -1 : 1);
      else if (key.pageUp || key.pageDown) {
        view.top = clamp(view.top + (key.pageUp ? -height : height), rows.length - height);
        redraw();
      } else if (key.home || key.end) {
        view.top = key.home ? 0 : Math.max(0, rows.length - height);
        redraw();
      }
    },
    (text) => {
      if (input) update(insertText(input.value, text));
    },
    active,
    onMouse,
    () => (input ? selectedText(input.value) : ""),
  );
  return (
    <Box width={rect.width} height={rect.height} flexDirection="column" overflow="hidden">
      <Text wrap="truncate" bold {...(colors.muted ? { color: colors.muted } : {})}>
        {fit(`资料${status ? ` · ${status}` : ""}`, rect.width)}
      </Text>
      {Array.from({ length: height }, (_, offset) => {
        const row = rows[view.top + offset];
        if (row?.edit) {
          if (row.editorRow !== 0) return null;
          const count = rows.filter((entry) => entry.edit && entry.key === row.key).length;
          return (
            <Box key={`editor/${row.key}`} width={rect.width}>
              <Text {...(colors.muted ? { color: colors.muted } : {})}>{row.prefix}</Text>
              <EditorView
                value={row.edit.value}
                columns={Math.max(1, rect.width - stringWidth(row.prefix ?? "› "))}
                rows={Math.min(count, height - offset)}
                left={rect.x + stringWidth(row.prefix ?? "› ")}
                top={rect.y + 1 + offset}
                active={active}
                placeholder={"_".repeat(
                  Math.min(8, Math.max(1, rect.width - stringWidth(row.prefix ?? "› "))),
                )}
                label={row.edit.skills ? "专业技能" : row.edit.field.label}
              />
            </Box>
          );
        }
        const hover = Boolean(
          row?.action &&
          pointer &&
          contains({ ...rect, y: rect.y + 1 + offset, height: 1 }, pointer.x, pointer.y),
        );
        const selected = active && row?.key === view.selected;
        return (
          <Text
            key={offset}
            wrap="truncate"
            bold={Boolean(selected || hover || row?.key.startsWith("heading/"))}
            inverse={Boolean((selected || hover) && !colors.hover)}
            {...(colors.muted
              ? { color: selected || hover ? colors.hoverText! : colors.muted }
              : {})}
            {...((selected || hover) && colors.hover ? { backgroundColor: colors.hover } : {})}
          >
            {fit(`${selected ? "› " : row?.action ? "  " : ""}${row?.text ?? " "}`, rect.width)}
          </Text>
        );
      })}
    </Box>
  );
}
