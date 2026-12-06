import type { FactDraft } from "@daijob/core/schema";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ChevronDown, LibraryBig, Plus, Search, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Page } from "../../components/empty-page.tsx";
import { Button } from "../../components/ui/button.tsx";
import { DropdownMenu } from "../../components/ui/dropdown-menu.tsx";
import { EmptyState } from "../../components/ui/empty-state.tsx";
import { Input } from "../../components/ui/input.tsx";
import { Kbd } from "../../components/ui/kbd.tsx";
import { FactCard } from "./fact-card.tsx";
import {
  FactGroup,
  FactLibrarySkeleton,
  factGroups,
  factOrder,
  groupOf,
  GroupNavigation,
  type FactRow,
  type Group,
  useCurrentGroup,
} from "./fact-groups.tsx";
import { findFacts, libraryKey, readLibrary, searchKey } from "./facts-api.ts";
import { PersonalFacts } from "./personal-facts.tsx";
import { useFactEditor } from "./use-fact-editor.ts";
import "./facts.css";

export function FactsPage({
  openImport,
  importedIds,
}: { openImport?: () => void; importedIds?: string[] } = {}) {
  const library = useQuery({
    queryKey: libraryKey,
    queryFn: ({ signal }) => readLibrary(signal),
    retry: false,
  });
  const editor = useFactEditor(library.data);
  const [active, setActive] = useState<string>();
  const [fresh, setFresh] = useState<string>();
  const [highlighted, setHighlighted] = useState(() => new Set(importedIds));
  useEffect(() => {
    if (!highlighted.size) return;
    const timer = window.setTimeout(() => setHighlighted(new Set()), 5000);
    return () => window.clearTimeout(timer);
  }, [highlighted]);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const searchBox = useRef<HTMLInputElement>(null);
  const composing = useRef(false);
  const newSelection = useRef<(typeof factGroups)[number] | null>(null);
  const search = useInfiniteQuery({
    queryKey: [...searchKey, query],
    queryFn: ({ signal, pageParam }) => findFacts(query, pageParam, signal),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const offset = pages.reduce((total, page) => total + page.entries.length, 0);
      return offset < last.total && offset <= 10_000 && last.entries.length ? offset : undefined;
    },
    enabled: !!query,
    retry: false,
  });

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (composing.current) {
        if (event.key === "/") event.stopPropagation();
        return;
      }
      if (
        event.isComposing ||
        event.keyCode === 229 ||
        event.defaultPrevented ||
        event.altKey ||
        event.repeat ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        )
      )
        return;
      const target = event.target instanceof Element ? event.target : null;
      const isInput = target?.closest('input, textarea, select, [contenteditable="true"]');
      if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.shiftKey && !isInput) {
        event.preventDefault();
        searchBox.current?.focus();
      }
      const id =
        target?.closest<HTMLElement>("[data-fact-card]")?.dataset.factCard ??
        (!isInput ? active : undefined);
      if (id && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        editor.travel(id, event.shiftKey);
      }
    }
    document.addEventListener("keydown", keydown, true);
    return () => document.removeEventListener("keydown", keydown, true);
  }, [active, editor]);

  const all = library.data?.entries ?? [];
  const resultIds = new Set(
    search.data?.pages.flatMap((page) => page.entries.map((entry) => entry.fact.id)),
  );
  const terms = query ? (search.data?.pages[0]?.terms ?? []) : [];
  const activeDraft = (active && editor.edits.get(active)?.frame.draft) || undefined;
  const activeGroup = activeDraft?.type === "personal" ? groupOf(activeDraft) : undefined;
  const entries = query
    ? all.filter(
        (entry) =>
          entry.fact.id === active ||
          groupOf(entry.draft) === activeGroup ||
          resultIds.has(entry.fact.id),
      )
    : all;
  const rows = entries.map((entry) => ({ id: entry.fact.id, entry, draft: entry.draft }));
  const newDraft = fresh && editor.edits.get(fresh)?.frame.draft;
  const availableGroups = factGroups.filter(
    (group) =>
      group.id !== "target" ||
      library.data?.personalFields.some((option) => option.value === "targetRole"),
  );
  const groups = availableGroups
    .map((group) => {
      const items: FactRow[] = rows
        .filter((row) => groupOf(row.draft) === group.id)
        .sort((a, b) => factOrder(a.draft, b.draft));
      if (
        fresh &&
        newDraft &&
        groupOf(newDraft) === group.id &&
        !all.some((entry) => entry.fact.id === fresh)
      )
        items.unshift({ id: fresh, draft: newDraft });
      return { group, items, count: items.filter((item) => item.entry).length };
    })
    .filter(({ items }) => !query || items.length);
  const { current, select } = useCurrentGroup(groups.map(({ group }) => group.id));

  function scrollToGroup(id: string) {
    select(`facts-${id}`);
    requestAnimationFrame(() => {
      const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document
        .getElementById(`facts-${id}`)
        ?.scrollIntoView({ block: "start", behavior: smooth ? "smooth" : "instant" });
    });
  }
  function beginPersonal(group: Group) {
    for (const entry of all.filter(({ draft }) => groupOf(draft) === group.id)) {
      editor.begin(entry.fact.id, entry.draft, entry);
    }
  }
  function add(group: Group) {
    const id = crypto.randomUUID();
    const draft: FactDraft = { type: group.type, items: {}, fields: {} };
    if (group.type === "personal") {
      beginPersonal(group);
      const used = new Set(
        all
          .filter(({ draft }) => groupOf(draft) === group.id)
          .map(({ draft }) => draft.fields.field),
      );
      const next = library.data?.personalFields.find(
        ({ value }) => value !== "targetRole" && !used.has(value),
      )?.value;
      draft.fields.field = group.id === "target" ? "targetRole" : (next ?? "name");
    }
    editor.begin(id, draft);
    setText("");
    setQuery("");
    setFresh(id);
    setActive(id);
    scrollToGroup(group.id);
  }
  function finish(id: string) {
    const draft = editor.edits.get(id)?.frame.draft;
    const isDraft =
      !all.some((entry) => entry.fact.id === id) &&
      !editor.edits.get(id)?.base &&
      draft &&
      (Object.entries(draft.fields).some(([key, value]) => key !== "field" && value.trim()) ||
        Object.values(draft.items).some((items) => items.some((item) => item.text.trim())));
    setActive((old) => (old === id ? undefined : old));
    setFresh((old) => (old === id && !isDraft ? undefined : old));
  }
  const canAdd = !!library.data;
  const empty = canAdd && !all.length && !fresh && !query;
  const importButton = (
    <Button onClick={openImport}>
      <Upload aria-hidden className="size-4" />
      导入旧简历
    </Button>
  );
  function addMenu(label: string) {
    return (
      <DropdownMenu
        label="选择事实类型"
        onCloseAutoFocus={(event) => {
          const group = newSelection.current;
          if (!group) return;
          newSelection.current = null;
          event.preventDefault();
          add(group);
        }}
        trigger={
          <Button variant="secondary" disabled={!canAdd}>
            <Plus aria-hidden className="size-4" />
            {label}
            <ChevronDown aria-hidden className="size-3.5" />
          </Button>
        }
        items={availableGroups.map((group) => ({
          label: group.title,
          icon: <group.icon aria-hidden className="size-4" />,
          onSelect: () => {
            newSelection.current = group;
          },
        }))}
      />
    );
  }

  return (
    <div
      className="facts-page"
      onCompositionStartCapture={() => {
        composing.current = true;
      }}
      onCompositionEndCapture={() => {
        composing.current = false;
      }}
    >
      <Page
        title="事实库"
        action={
          <div className="facts-toolbar flex min-w-0 flex-auto flex-wrap items-center justify-end gap-2">
            <div className="relative w-70 max-w-full">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
              />
              <Input
                ref={searchBox}
                type="search"
                aria-label="搜索事实"
                placeholder="搜索事实"
                maxLength={500}
                className="pl-9 pr-10"
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  if (!composing.current) setQuery(event.target.value.trim());
                }}
                onCompositionEnd={(event) => setQuery(event.currentTarget.value.trim())}
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2">
                <Kbd>/</Kbd>
              </span>
            </div>
            {!empty && (
              <>
                {addMenu("新建")}
                {importButton}
              </>
            )}
          </div>
        }
      >
        {editor.archiveFailure && (
          <div
            role="alert"
            className="mb-4 flex items-center gap-2 rounded-panel bg-danger-soft px-4 py-2 text-danger"
          >
            撤销归档失败 · {editor.archiveFailure.message}
            <Button variant="ghost" size="sm" onClick={editor.archiveFailure.retry}>
              重试
            </Button>
          </div>
        )}
        {library.isError || (query && search.isError && !search.data) ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-panel border border-edge bg-panel p-4 text-danger"
          >
            {library.isError ? "事实库暂时无法读取" : "暂时无法搜索事实"}
            <Button
              variant="ghost"
              onClick={() => void (library.isError ? library.refetch() : search.refetch())}
            >
              重试
            </Button>
          </div>
        ) : library.isPending || (query && search.isPending && !active) ? (
          <FactLibrarySkeleton />
        ) : empty || (query && !entries.length) ? (
          <div className="mt-empty-offset">
            <EmptyState
              icon={query ? Search : LibraryBig}
              heading={query ? "没有匹配的事实" : "还没有职业事实"}
              description={
                <p>
                  {query
                    ? "换个关键词，或清除搜索查看全部事实。"
                    : "在这里整理经历、技能和基本信息，供简历引用。"}
                </p>
              }
              action={
                query ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setText("");
                      setQuery("");
                      searchBox.current?.focus();
                    }}
                  >
                    清除搜索
                  </Button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-2">
                    {importButton}
                    {addMenu("手动新建")}
                  </div>
                )
              }
            />
          </div>
        ) : (
          library.data && (
            <div className="facts-layout">
              <GroupNavigation groups={groups} current={current} onSelect={scrollToGroup} />
              <div className="grid min-w-0 gap-4">
                {query && search.data && (
                  <p role="status" className="text-xs text-muted">
                    找到 {search.data.pages[0]?.total ?? 0} 条事实
                  </p>
                )}
                {groups.map(({ group, items, count }) => {
                  const data = library.data;
                  if (!data) return null;
                  return (
                    <FactGroup key={group.id} group={group} count={count} add={() => add(group)}>
                      {group.type === "personal" && items.length > 0 ? (
                        <PersonalFacts
                          group={group}
                          items={items}
                          library={data}
                          terms={terms}
                          editor={editor}
                          activeId={active}
                          highlighted={highlighted}
                          finish={finish}
                          setActive={(id) => {
                            beginPersonal(group);
                            setActive(id);
                          }}
                        />
                      ) : (
                        items.map(({ id, entry, draft }) => (
                          <FactCard
                            key={id}
                            id={id}
                            {...(entry && { entry })}
                            library={data}
                            terms={terms}
                            draft={
                              active === id ? (editor.edits.get(id)?.frame.draft ?? draft) : draft
                            }
                            editor={editor}
                            active={id === active}
                            highlighted={highlighted.has(id)}
                            activate={() => {
                              editor.begin(id, draft, entry);
                              setActive(id);
                            }}
                            finish={() => finish(id)}
                          />
                        ))
                      )}
                      {items.length === 0 && (
                        <p className="px-4 py-3 text-muted">还没有{group.title}</p>
                      )}
                    </FactGroup>
                  );
                })}
                {query && search.hasNextPage && (
                  <Button
                    variant="secondary"
                    loading={search.isFetchingNextPage}
                    className="justify-self-start"
                    onClick={() => void search.fetchNextPage()}
                  >
                    {search.isFetchNextPageError ? "重试加载更多" : "加载更多"}
                  </Button>
                )}
              </div>
            </div>
          )
        )}
      </Page>
    </div>
  );
}
