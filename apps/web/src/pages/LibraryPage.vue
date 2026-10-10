<script setup lang="ts">
import AppDialog from "../components/AppDialog.vue";
import AppCombobox from "../components/AppCombobox.vue";
import AppSelect from "../components/AppSelect.vue";
import { ref, computed, onMounted, watch } from "vue";
import { useDebounceFn, useIntervalFn } from "@vueuse/core";
import { useRoute } from "vue-router";
import {
  entryKinds,
  kindLabels,
  type EntryContent,
  type EntryView,
  type EntryRevision,
  type ImportDocument,
  type Task,
} from "@daijob/core/contracts";
import { api, json, attempt, notice, errorNotice, date, clone } from "../api";
import EntryForm from "../components/EntryForm.vue";
import ComparePanel from "../components/ComparePanel.vue";

const importTask = ref<Task | null>(null);
const pendingImports = ref<ImportDocument[]>([]);
const route = useRoute();
const entries = ref<EntryView[]>([]);
const selected = ref<EntryView | null>(null);
const category = ref("all");
const search = ref("");
const archived = ref(false);
const editing = ref(false);
const busy = ref(false);
const tab = ref("content");
const empty = (): EntryContent => ({ kind: "project", title: "", fields: {}, body: "", tags: [] });
const content = ref<EntryContent>(empty());
const draftStatus = ref("");
const history = ref<EntryRevision[]>([]);
const left = ref("");
const right = ref("");
const importDoc = ref<ImportDocument | null>(null);
const importIndex = ref(0);
const importContent = ref<EntryContent>(empty());
const mergeTarget = ref("");
const visible = computed(() =>
  entries.value.filter(
    (e) =>
      (archived.value || !e.archived) &&
      (category.value === "all" || e.revision.content.kind === category.value) &&
      `${e.revision.content.title} ${e.revision.content.body}`
        .toLowerCase()
        .includes(search.value.toLowerCase()),
  ),
);
const compareText = (id: string) => {
  const r = history.value.find((x) => x.id === id);
  return r
    ? [
        r.content.title,
        ...Object.entries(r.content.fields).map(([k, v]) => `${k}：${v}`),
        r.content.body,
      ].join("\n")
    : "";
};
const duplicates = computed(() =>
  entries.value.filter(
    (e) =>
      e.revision.content.kind === importContent.value.kind &&
      (e.revision.content.title === importContent.value.title ||
        e.revision.content.body === importContent.value.body),
  ),
);
async function load() {
  entries.value = await api<EntryView[]>("/entries?archived=true");
  pendingImports.value = await api<ImportDocument[]>("/imports");
}
async function open(entry: EntryView) {
  selected.value = await api<EntryView>(`/entries/${entry.id}`);
  content.value = clone(selected.value.draft?.content ?? selected.value.revision.content);
  tab.value = "content";
  editing.value = true;
  draftStatus.value = selected.value.draft ? "已恢复未提交草稿" : "所有修改已保存";
  history.value = await api<EntryRevision[]>(`/entries/${entry.id}/history`);
  left.value = history.value[1]?.id ?? history.value[0]?.id ?? "";
  right.value = history.value[0]?.id ?? "";
  const requested =
    typeof route.query.revision === "string"
      ? history.value.find((x) => x.id === route.query.revision)
      : undefined;
  if (requested) {
    right.value = requested.id;
    tab.value = "history";
  }
}
async function add() {
  await attempt(async () => {
    selected.value = null;
    const draft = await api<{ content: EntryContent } | null>("/drafts/new-entry");
    content.value = draft?.content ?? empty();
    editing.value = true;
    tab.value = "content";
    draftStatus.value = draft ? "已恢复未提交草稿" : "新资料";
  });
}
const autosave = useDebounceFn(async (id: string, base: string, draft: EntryContent) => {
  if (selected.value?.id === id && selected.value.revisionId !== base) return;
  try {
    await api(`/entries/${id}/draft`, json("PUT", { baseRevisionId: base, content: draft }));
    if (selected.value?.id === id) draftStatus.value = "草稿已自动保存";
  } catch (e) {
    errorNotice.value = e instanceof Error ? e.message : "草稿保存失败";
  }
}, 600);
const scratchsave = useDebounceFn(async (draft: EntryContent) => {
  if (selected.value) return;
  await attempt(async () => {
    await api("/drafts/new-entry", json("PUT", draft));
    draftStatus.value = "草稿已自动保存";
  });
}, 600);
watch(
  content,
  () => {
    if (!selected.value && editing.value) {
      draftStatus.value = "正在保存草稿…";
      void scratchsave(clone(content.value));
    }
    if (
      selected.value &&
      tab.value === "content" &&
      (JSON.stringify(content.value) !== JSON.stringify(selected.value.revision.content) ||
        draftStatus.value === "草稿已自动保存" ||
        draftStatus.value === "正在保存草稿…")
    ) {
      draftStatus.value = "正在保存草稿…";
      void autosave(selected.value.id, selected.value.revisionId, clone(content.value));
    }
  },
  { deep: true },
);
async function save() {
  busy.value = true;
  await attempt(async () => {
    const saved = selected.value
      ? await api<EntryView>(
          `/entries/${selected.value.id}`,
          json("PUT", { baseRevisionId: selected.value.revisionId, content: content.value }),
        )
      : await api<EntryView>("/entries", json("POST", content.value));
    await open(saved);
    await api("/drafts/new-entry", { method: "DELETE" });
    await load();
    notice.value = "资料已保存，引用它的简历会显示更新提示。";
  });
  busy.value = false;
}
async function restore() {
  if (!selected.value) return;
  await attempt(async () => {
    const result = await api<EntryView>(
      `/entries/${selected.value!.id}/restore`,
      json("POST", { revisionId: left.value, baseRevisionId: selected.value!.revisionId }),
    );
    await load();
    await open(result);
    notice.value = "已恢复为新版本，历史记录保持不变。";
  });
}
async function toggleArchive() {
  if (!selected.value) return;
  await attempt(async () => {
    const result = await api<EntryView>(
      `/entries/${selected.value!.id}/archive`,
      json("POST", {
        archived: !selected.value!.archived,
        baseRevisionId: selected.value!.revisionId,
      }),
    );
    await load();
    await open(result);
  });
}
async function upload(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  busy.value = true;
  await attempt(async () => {
    const form = new FormData();
    form.append("file", file);
    importDoc.value = await api<ImportDocument>("/imports", { method: "POST", body: form });
    importIndex.value = 0;
    nextImport();
  });
  busy.value = false;
  (event.target as HTMLInputElement).value = "";
}
const { pause: stopImport, resume: pollImport } = useIntervalFn(
  () =>
    attempt(async () => {
      if (!importTask.value) return;
      importTask.value = await api<Task>(`/tasks/${importTask.value.id}`);
      if (importTask.value.status !== "running") {
        stopImport();
        if (importTask.value.resultId) {
          importDoc.value = await api<ImportDocument>(`/imports/${importTask.value.resultId}`);
          importIndex.value = 0;
          nextImport();
        }
        await load();
      }
    }),
  800,
  { immediate: false },
);
async function splitImport() {
  if (!importDoc.value) return;
  await attempt(async () => {
    importTask.value = await api<Task>(`/imports/${importDoc.value!.id}/split`, json("POST", {}));
    pollImport();
  });
}
function nextImport() {
  if (!importDoc.value) return;
  while (importDoc.value.decisions[String(importIndex.value)]) importIndex.value++;
  const draft = importDoc.value.drafts[importIndex.value];
  if (!draft) {
    importDoc.value = null;
    notice.value = "导入确认完成。";
    return;
  }
  importContent.value = clone(draft);
  mergeTarget.value = "";
}
async function confirmImport(action: "create" | "merge" | "skip") {
  if (!importDoc.value) return;
  const target = entries.value.find((e) => e.id === mergeTarget.value);
  await attempt(async () => {
    importDoc.value = await api<ImportDocument>(
      `/imports/${importDoc.value!.id}/confirm`,
      json("POST", [
        {
          index: importIndex.value,
          action,
          content: importContent.value,
          ...(target ? { entryId: target.id, baseRevisionId: target.revisionId } : {}),
        },
      ]),
    );
    await load();
    nextImport();
  });
}
onMounted(() =>
  attempt(async () => {
    await load();
    const found = entries.value.find((e) => e.id === route.query.entry);
    if (found) await open(found);
  }),
);
watch(
  () => route.query.entry,
  () => {
    const found = entries.value.find((e) => e.id === route.query.entry);
    if (found) void attempt(() => open(found));
  },
);
</script>
<template>
  <div class="page">
    <header class="page-heading">
      <div>
        <h1>资料库</h1>
      </div>
      <div class="actions">
        <label class="button secondary upload"
          ><span class="icon i-lucide-upload" aria-hidden="true" /> 导入简历<input
            type="file"
            accept=".md,.txt,.pdf,.docx"
            hidden
            :disabled="busy"
            @change="upload" /></label
        ><button class="primary" @click="add">
          <span class="icon i-lucide-plus" aria-hidden="true" /> 新建资料
        </button>
      </div>
    </header>
    <div v-if="pendingImports.length" class="banner actions">
      <span>{{ pendingImports.length }} 份导入尚待确认</span
      ><button
        v-for="d in pendingImports"
        :key="d.id"
        class="secondary"
        @click="
          importDoc = d;
          importIndex = 0;
          nextImport();
        "
      >
        继续：{{ d.fileName }}
      </button>
    </div>
    <div class="section-toolbar">
      <div class="tabs">
        <button :class="{ selected: category === 'all' }" @click="category = 'all'">全部资料</button
        ><button
          v-for="kind in entryKinds"
          :key="kind"
          :class="{ selected: category === kind }"
          @click="category = kind"
        >
          {{ kindLabels[kind] }}
        </button>
      </div>
      <div class="filter-actions">
        <input
          v-model="search"
          class="search"
          placeholder="搜索资料"
          aria-label="搜索资料"
        /><button
          class="icon-button archive-toggle"
          :class="{ active: archived }"
          :aria-label="archived ? '隐藏归档资料' : '显示归档资料'"
          :title="archived ? '隐藏归档资料' : '显示归档资料'"
          :aria-pressed="archived"
          @click="archived = !archived"
        >
          <span
            class="icon"
            :class="archived ? 'i-lucide-eye' : 'i-lucide-eye-off'"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>

    <div class="library-layout" :class="{ 'has-editor': editing }">
      <div class="entry-grid" :class="{ compact: editing }">
        <button
          v-for="entry in visible"
          :key="entry.id"
          class="entry-card"
          :class="{ current: selected?.id === entry.id, archived: entry.archived }"
          @click="attempt(() => open(entry))"
        >
          <div class="card-top">
            <span class="kind-tag">{{ kindLabels[entry.revision.content.kind] }}</span
            ><span class="version">v{{ entry.revision.number }}</span>
          </div>
          <h3 :title="entry.revision.content.title">{{ entry.revision.content.title }}</h3>
          <p class="card-preview">
            {{ entry.revision.content.body || "尚未填写正文" }}
          </p>
          <div class="tag-row">
            <span v-for="tag in entry.revision.content.tags.slice(0, 3)" :key="tag">{{ tag }}</span>
          </div>
          <footer>
            <span>{{ entry.usedBy.length ? `${entry.usedBy.length} 份简历引用` : "尚未引用" }}</span
            ><span
              >{{ date(entry.updatedAt) }}
              <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
            /></span>
          </footer>
        </button>
        <div v-if="!visible.length" class="empty-state">
          <div class="empty-icon"><span class="icon i-lucide-library" aria-hidden="true" /></div>
          <h2>暂无资料</h2>
          <p>导入简历或新建资料条目。</p>
          <button class="primary" @click="add">创建第一条资料</button>
        </div>
      </div>
      <section v-if="editing" class="editor-panel">
        <header class="panel-heading">
          <div>
            <p v-if="selected" class="eyebrow">资料版本 {{ selected.revision.number }}</p>
            <h2>{{ selected?.revision.content.title || "新建资料" }}</h2>
          </div>
          <button class="icon-button" aria-label="关闭编辑" @click="editing = false">
            <span class="icon i-lucide-x" aria-hidden="true" />
          </button>
        </header>
        <div v-if="selected" class="tabs panel-tabs">
          <button :class="{ selected: tab === 'content' }" @click="tab = 'content'">编辑</button
          ><button
            v-if="selected"
            :class="{ selected: tab === 'history' }"
            @click="tab = 'history'"
          >
            历史 · {{ history.length }}</button
          ><button
            v-if="selected"
            :class="{ selected: tab === 'references' }"
            @click="tab = 'references'"
          >
            引用 · {{ selected.usedBy.length }}
          </button>
        </div>
        <div v-if="tab === 'content'">
          <RouterLink v-if="selected" :to="`/agent?entry=${selected.id}`" class="text-button"
            >助手整理 <span class="icon i-lucide-arrow-up-right" aria-hidden="true" /></RouterLink
          ><EntryForm v-model="content" />
          <footer class="editor-footer">
            <span class="hint">{{ draftStatus }}</span
            ><button v-if="selected" class="text-button" @click="toggleArchive">
              {{ selected.archived ? "取消归档" : "归档" }}</button
            ><button class="primary" :disabled="busy || !content.title.trim()" @click="save">
              保存版本
            </button>
          </footer>
        </div>
        <div v-else-if="tab === 'history'" class="form-stack">
          <p class="hint">比较任意两个版本。恢复操作会创建新版本。</p>
          <div class="form-row">
            <label
              >对比版本<AppSelect
                v-model="left"
                aria-label="对比版本"
                :options="
                  history.map((r) => ({
                    value: r.id,
                    label: `版本 ${r.number} · ${date(r.createdAt)}`,
                  }))
                " /></label
            ><label
              >基准版本<AppSelect
                v-model="right"
                aria-label="基准版本"
                :options="
                  history.map((r) => ({
                    value: r.id,
                    label: `版本 ${r.number} · ${date(r.createdAt)}`,
                  }))
                "
            /></label>
          </div>
          <ComparePanel :before="compareText(left)" :after="compareText(right)" /><button
            class="secondary"
            @click="restore"
          >
            将左侧版本恢复为新版本
          </button>
          <ol class="timeline">
            <li v-for="r in history" :key="r.id">
              <b>v{{ r.number }} · {{ r.summary }}</b
              ><small>{{ date(r.createdAt) }} · {{ r.source.label }}</small>
            </li>
          </ol>
        </div>
        <div v-else class="form-stack">
          <p v-if="!selected?.usedBy.length" class="hint">还没有简历引用这条资料。</p>
          <RouterLink
            v-for="resume in selected?.usedBy"
            :key="resume.id"
            :to="`/resumes?id=${resume.id}`"
            class="reference-link"
            ><span class="icon i-lucide-file-user" aria-hidden="true" /> {{ resume.title }}
            <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
          /></RouterLink>
        </div>
      </section>
    </div>
    <AppDialog
      v-if="importDoc"
      :title="`导入确认：${importDoc.fileName}`"
      wide
      @close="importDoc = null"
    >
      <header class="panel-heading">
        <div>
          <p class="eyebrow">导入确认 {{ importIndex + 1 }} / {{ importDoc.drafts.length }}</p>
          <h2>{{ importDoc.fileName }}</h2>
        </div>
        <button aria-label="关闭导入" @click="importDoc = null">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </header>
      <div class="actions">
        <button
          v-if="!Object.keys(importDoc.decisions).length"
          class="secondary"
          :disabled="importTask?.status === `running`"
          @click="splitImport"
        >
          AI 拆分为独立经历</button
        ><button
          v-if="importTask?.status === `running`"
          @click="
            attempt(async () => {
              await api(`/tasks/${importTask!.id}/cancel`, json(`POST`, {}));
            })
          "
        >
          取消</button
        ><span v-if="importTask" class="hint">{{ importTask.message }}</span>
      </div>
      <div class="import-layout">
        <div>
          <h4>原始文件</h4>
          <pre class="source-text">{{ importDoc.text }}</pre>
        </div>
        <div>
          <EntryForm v-model="importContent" />
          <div v-if="duplicates.length" class="banner warning">
            发现相似资料，请检查是否应该合并。
          </div>
          <label
            >合并到已有资料（可选）<AppCombobox
              v-model="mergeTarget"
              aria-label="合并到已有资料（可选）"
              :options="[
                { value: '', label: '新建独立资料' },
                ...entries.map((e) => ({ value: e.id, label: e.revision.content.title })),
              ]"
          /></label>
          <details v-if="mergeTarget">
            <summary>查看已有内容，编辑上方内容后再确认合并</summary>
            <pre>{{ entries.find((e) => e.id === mergeTarget)?.revision.content.body }}</pre>
          </details>
          <footer class="editor-footer">
            <button class="text-button" @click="confirmImport('skip')">跳过</button
            ><button class="primary" @click="confirmImport(mergeTarget ? 'merge' : 'create')">
              {{ mergeTarget ? "确认合并" : "确认保存" }}
            </button>
          </footer>
        </div>
      </div>
    </AppDialog>
  </div>
</template>
