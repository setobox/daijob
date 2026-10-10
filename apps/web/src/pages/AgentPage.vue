<script setup lang="ts">
import AppDialog from "../components/AppDialog.vue";
import AppCombobox from "../components/AppCombobox.vue";
import AppSelect from "../components/AppSelect.vue";
import { ref, onMounted, computed, nextTick } from "vue";
import { useIntervalFn } from "@vueuse/core";
import { useRoute } from "vue-router";
import type {
  AgentSession,
  ResumeView,
  EntryView,
  ExportSnapshot,
  Task,
  ChangeProposal,
  RetrievedPassage,
} from "@daijob/core/contracts";
import { api, json, attempt, date, notice } from "../api";
import ProposalReview from "../components/ProposalReview.vue";
const route = useRoute();
const sessions = ref<AgentSession[]>([]);
const selected = ref<AgentSession | null>(null);
const resumes = ref<ResumeView[]>([]);
const entries = ref<EntryView[]>([]);
const snapshots = ref<ExportSnapshot[]>([]);
const scope = ref("");
const snapshot = ref("");
const editable = ref("");
const text = ref("");
const task = ref<Task | null>(null);
const busy = ref(false);
const pending = ref<ChangeProposal[]>([]);
const source = ref<RetrievedPassage | null>(null);
const bottom = ref<HTMLElement | null>(null);
const running = computed(
  () =>
    task.value?.status === "running" ||
    selected.value?.messages.some((m) => m.status === "running"),
);
async function load() {
  [sessions.value, resumes.value, entries.value] = await Promise.all([
    api<AgentSession[]>("/agent/sessions"),
    api<ResumeView[]>("/resumes"),
    api<EntryView[]>("/entries"),
  ]);
}
async function open(s: AgentSession) {
  selected.value = await api<AgentSession>(`/agent/sessions/${s.id}`);
  const active = selected.value.messages.find((m) => m.status === `running`);
  task.value = active?.taskId ? await api<Task>(`/tasks/${active.taskId}`) : null;
  await nextTick();
  bottom.value?.scrollIntoView({ block: "end" });
}
async function scopeChanged() {
  snapshot.value = "";
  snapshots.value = scope.value
    ? await api<ExportSnapshot[]>(`/resumes/${scope.value}/exports`)
    : [];
}
function fresh() {
  selected.value = null;
  task.value = null;
  pending.value = [];
}
const { pause, resume: poll } = useIntervalFn(
  () =>
    attempt(async () => {
      if (!selected.value) return;
      selected.value = await api<AgentSession>(`/agent/sessions/${selected.value.id}`);
      if (task.value) task.value = await api<Task>(`/tasks/${task.value.id}`);
      if (!selected.value.messages.some((m) => m.status === "running")) {
        pause();
        await load();
        await nextTick();
        bottom.value?.scrollIntoView({ block: "end" });
      }
    }),
  800,
  { immediate: false },
);
async function send() {
  if (!text.value.trim() || running.value || busy.value) return;
  busy.value = true;
  await attempt(async () => {
    if (!selected.value)
      selected.value = await api<AgentSession>(
        "/agent/sessions",
        json(
          "POST",
          snapshot.value
            ? { snapshotId: snapshot.value }
            : scope.value
              ? { resumeId: scope.value }
              : {},
        ),
      );
    task.value = await api<Task>(
      `/agent/sessions/${selected.value.id}/messages`,
      json("POST", { text: text.value, ...(editable.value ? { entryId: editable.value } : {}) }),
    );
    text.value = "";
    selected.value = await api<AgentSession>(`/agent/sessions/${selected.value.id}`);
    poll();
  });
  busy.value = false;
}
async function cancel() {
  if (task.value)
    await attempt(async () => {
      await api(`/tasks/${task.value!.id}/cancel`, json("POST", {}));
    });
}
async function showProposals(ids: string[]) {
  await attempt(async () => {
    pending.value = (await api<ChangeProposal[]>("/proposals")).filter(
      (p) => ids.includes(p.id) && p.status === "pending",
    );
    if (!pending.value.length) notice.value = "这些提案已经处理。";
  });
}
onMounted(() =>
  attempt(async () => {
    await load();
    if (typeof route.query.entry === "string") editable.value = route.query.entry;
    if (typeof route.query.resume === "string") {
      scope.value = route.query.resume;
      await scopeChanged();
    }
    if (typeof route.query.prompt === "string") text.value = route.query.prompt;
  }),
);
</script>
<template>
  <div class="page">
    <header class="page-heading compact-heading">
      <div>
        <h1>助手</h1>
      </div>
      <button class="secondary" @click="fresh">
        <span class="icon i-lucide-plus" aria-hidden="true" /> 新对话
      </button>
    </header>
    <div class="agent-layout">
      <aside class="conversation-list">
        <button
          v-for="s in sessions"
          :key="s.id"
          :class="{ selected: selected?.id === s.id }"
          @click="
            attempt(async () => {
              await open(s);
              if (s.messages.some((m) => m.status === 'running')) poll();
            })
          "
        >
          <b>{{ s.title }}</b
          ><small>{{ date(s.updatedAt) }}</small>
        </button>
        <p v-if="!sessions.length" class="hint">对话和引用保存在本机。</p>
      </aside>
      <section class="chat-panel">
        <div v-if="!selected" class="chat-scope form-row">
          <label
            >检索范围<AppSelect
              v-model="scope"
              aria-label="检索范围"
              :options="[
                { value: '', label: '最新已确认资料' },
                ...resumes.map((r) => ({
                  value: r.id,
                  label: `${r.revision.content.title} · 引用版本与 JD`,
                })),
              ]"
              @update:model-value="attempt(scopeChanged)" /></label
          ><label v-if="snapshots.length"
            >历史快照<AppSelect
              v-model="snapshot"
              aria-label="历史快照"
              :options="[
                { value: '', label: '当前简历引用' },
                ...snapshots.map((s) => ({
                  value: s.id,
                  label: `${s.note || s.content.title} · ${date(s.createdAt)}`,
                })),
              ]"
          /></label>
        </div>
        <div v-else class="chat-scope hint">
          {{
            selected.snapshotId
              ? "正在分析历史导出快照"
              : selected.resumeId
                ? "正在分析简历引用与 JD"
                : "正在检索最新已确认资料"
          }}
        </div>
        <div class="chat-messages">
          <div v-if="!selected?.messages.length" class="empty-state">
            <div class="empty-icon">
              <span class="icon i-lucide-messages-square" aria-hidden="true" />
            </div>
            <h2>新对话</h2>
            <p>可以询问某个项目的技术亮点，比较岗位要求，<br />或选择一条资料，提出改写方向。</p>
            <button
              class="secondary"
              @click="text = '请梳理商城项目的技术亮点，并说明还需要补充哪些证据。'"
            >
              梳理项目的技术亮点
            </button>
          </div>
          <article v-for="m in selected?.messages" :key="m.id" class="chat-message" :class="m.role">
            <span class="eyebrow">{{ m.role === "user" ? "你" : "助手" }}</span>
            <pre>{{ m.text || "正在检索并生成回答…" }}</pre>
            <small v-if="m.notice" class="hint">{{ m.notice }}</small>
            <div v-if="m.sources.length" class="source-grid">
              <button
                v-for="(p, i) in m.sources"
                :key="p.id"
                class="source-card"
                @click="source = p"
              >
                <span>[{{ i + 1 }}] {{ p.kind === "jd" ? "岗位要求" : "个人资料" }}</span
                ><b>{{ p.title }}</b
                ><small
                  >段落 {{ p.position + 1 }} · 查看来源
                  <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
                /></small>
              </button>
            </div>
            <button
              v-if="m.proposalIds.length"
              class="secondary"
              @click="showProposals(m.proposalIds)"
            >
              查看待确认修改 · {{ m.proposalIds.length }}</button
            ><span v-if="m.status === 'error' || m.status === 'cancelled'" class="hint"
              >可修改问题后重新发送。</span
            >
          </article>
          <div ref="bottom" />
        </div>
        <form class="chat-compose" @submit.prevent="send">
          <label
            >改写目标（可选）<AppCombobox
              v-model="editable"
              aria-label="改写目标（可选）"
              :options="[
                { value: '', label: '仅分析与回答' },
                ...entries.map((e) => ({ value: e.id, label: e.revision.content.title })),
              ]"
              :disabled="!!running" /></label
          ><textarea
            v-model="text"
            rows="3"
            maxlength="10000"
            placeholder="描述你想梳理的问题，或希望突出的岗位方向…"
            aria-label="发送给助手"
          />
          <footer class="actions">
            <span class="hint">{{
              task?.status === "running" ? task.message : "AI 建议需确认后才会进入正式资料。"
            }}</span
            ><button
              v-if="running"
              class="secondary"
              type="button"
              :disabled="!task"
              @click="cancel"
            >
              取消</button
            ><button v-else class="primary" type="submit" :disabled="busy || !text.trim()">
              发送 <span class="icon i-lucide-arrow-up-right" aria-hidden="true" />
            </button>
          </footer>
        </form>
      </section>
    </div>
    <AppDialog v-if="pending.length" title="确认 AI 修改建议" wide @close="pending = []">
      <header class="panel-heading">
        <h2>确认 AI 修改建议</h2>
        <button aria-label="关闭修改建议" @click="pending = []">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </header>
      <ProposalReview :proposals="pending" @done="pending = []" />
    </AppDialog>
    <AppDialog v-if="source" :title="source.title" @close="source = null">
      <header class="panel-heading">
        <h2>{{ source.title }}</h2>
        <button aria-label="关闭来源" @click="source = null">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </header>
      <p class="hint">
        {{ source.kind === "jd" ? "岗位要求，不能当作已有经历" : "引用的已确认资料版本" }} · 段落
        {{ source.position + 1 }}
      </p>
      <pre class="source-text">{{ source.text }}</pre>
      <RouterLink
        v-if="source.kind === 'entry'"
        :to="`/?entry=${source.sourceId}&revision=${source.revisionId}`"
        class="button secondary"
        >查看完整来源版本 <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
      /></RouterLink>
    </AppDialog>
  </div>
</template>
