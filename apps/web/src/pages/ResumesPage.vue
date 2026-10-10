<script setup lang="ts">
import AppCheckbox from "../components/AppCheckbox.vue";
import AppDialog from "../components/AppDialog.vue";
import AppSelect from "../components/AppSelect.vue";
import AppCombobox from "../components/AppCombobox.vue";
import { ref, onMounted, computed } from "vue";
import { useRoute } from "vue-router";
import {
  kindLabels,
  type EntryView,
  type EntryContent,
  type ResumeView,
  type ResumeContent,
  type ResumeRevision,
  type ChangeProposal,
  type PublicSettings,
} from "@daijob/core/contracts";
import { api, json, attempt, clone, notice, date } from "../api";
import EvaluationPanel from "../components/EvaluationPanel.vue";
import ExportPanel from "../components/ExportPanel.vue";
import EntryForm from "../components/EntryForm.vue";
import ComparePanel from "../components/ComparePanel.vue";
import ProposalReview from "../components/ProposalReview.vue";
const jevActive = ref(false);
const route = useRoute();
const resumes = ref<ResumeView[]>([]);
const entries = ref<EntryView[]>([]);
const selected = ref<ResumeView | null>(null);
const editing = ref(false);
const tab = ref("edit");
const busy = ref(false);
const empty = (): ResumeContent => ({
  title: "",
  targetRole: "",
  jd: "",
  blocks: [],
  fontSize: 12,
  lineHeight: 1.6,
});
const content = ref(empty());
const material = ref("");
const history = ref<ResumeRevision[]>([]);
const left = ref("");
const right = ref("");
const pending = ref<ChangeProposal[]>([]);
const newEntry = ref<EntryContent | null>(null);
const outdated = computed(() => resumes.value.filter((r) => r.outdatedBlockIds.length));
const changed = computed(
  () =>
    !selected.value ||
    JSON.stringify(content.value) !== JSON.stringify(selected.value.revision.content),
);
async function load() {
  [resumes.value, entries.value] = await Promise.all([
    api<ResumeView[]>("/resumes"),
    api<EntryView[]>("/entries?archived=true"),
  ]);
}
async function open(r: ResumeView) {
  selected.value = await api<ResumeView>(`/resumes/${r.id}`);
  content.value = clone(selected.value.revision.content);
  history.value = await api<ResumeRevision[]>(`/resumes/${r.id}/history`);
  left.value = history.value[1]?.id ?? history.value[0]?.id ?? "";
  right.value = history.value[0]?.id ?? "";
  editing.value = true;
  tab.value = "edit";
}
function add() {
  selected.value = null;
  content.value = empty();
  editing.value = true;
  tab.value = "edit";
}
function addBlock(id: string) {
  const entry = entries.value.find((e) => e.id === id);
  if (!entry) return;
  content.value.blocks.push({
    id: crypto.randomUUID(),
    entryId: id,
    revisionId: entry.revisionId,
    expression: entry.revision.content.body,
    visible: true,
  });
  material.value = "";
}
function move(index: number, direction: number) {
  const target = index + direction;
  if (target < 0 || target >= content.value.blocks.length) return;
  const [item] = content.value.blocks.splice(index, 1);
  if (item) content.value.blocks.splice(target, 0, item);
}
async function save() {
  busy.value = true;
  await attempt(async () => {
    const r = await api<ResumeView>(
      selected.value ? `/resumes/${selected.value.id}` : "/resumes",
      json(
        selected.value ? "PUT" : "POST",
        selected.value
          ? { baseRevisionId: selected.value.revisionId, content: content.value }
          : content.value,
      ),
    );
    await load();
    await open(r);
    notice.value = "简历版本已保存。";
  });
  busy.value = false;
}
async function sync(ids: string[]) {
  await attempt(async () => {
    pending.value = await api<ChangeProposal[]>(
      "/proposals/sync",
      json("POST", { resumeIds: ids }),
    );
  });
}
async function done() {
  const ids = [...new Set(pending.value.flatMap((p) => (p.resumeId ? [p.resumeId] : [])))];
  await load();
  if (selected.value) await open(selected.value);
  const remaining = ids.filter((id) =>
    resumes.value.some((r) => r.id === id && r.outdatedBlockIds.length),
  );
  pending.value = remaining.length
    ? await api<ChangeProposal[]>("/proposals/sync", json("POST", { resumeIds: remaining }))
    : [];
}
async function restore() {
  if (!selected.value) return;
  await attempt(async () => {
    const r = await api<ResumeView>(
      `/resumes/${selected.value!.id}/restore`,
      json("POST", { revisionId: left.value, baseRevisionId: selected.value!.revisionId }),
    );
    await load();
    await open(r);
  });
}
const historyText = (id: string) =>
  JSON.stringify(history.value.find((r) => r.id === id)?.content, null, 2) ?? "";
async function createEntry() {
  if (!newEntry.value) return;
  await attempt(async () => {
    const entry = await api<EntryView>("/entries", json("POST", newEntry.value));
    await load();
    addBlock(entry.id);
    newEntry.value = null;
    notice.value = "资料已确认保存，并加入当前简历。";
  });
}
onMounted(() =>
  attempt(async () => {
    await load();
    jevActive.value = (await api<PublicSettings>("/settings")).jev.active;
    const r = resumes.value.find((r) => r.id === route.query.id);
    if (r) await open(r);
  }),
);
const materialOptions = computed(() =>
  entries.value
    .filter((e) => !e.archived)
    .map((e) => ({
      value: e.id,
      label: `${kindLabels[e.revision.content.kind]} · ${e.revision.content.title}`,
    })),
);
</script>
<template>
  <div class="page">
    <header class="page-heading">
      <div>
        <h1>简历</h1>
      </div>
      <button class="primary" @click="add">
        <span class="icon i-lucide-plus" aria-hidden="true" /> 新建简历
      </button>
    </header>
    <div v-if="outdated.length" class="banner warning actions">
      <span>{{ outdated.length }} 份简历有资料更新</span
      ><button
        class="secondary"
        :disabled="editing && changed"
        @click="sync(outdated.map((r) => r.id))"
      >
        比较全部更新
      </button>
    </div>
    <div class="resume-layout" :class="{ 'with-editor': editing }">
      <aside class="resume-list">
        <button
          v-for="r in resumes"
          :key="r.id"
          class="entry-card"
          :class="{ current: selected?.id === r.id }"
          @click="attempt(() => open(r))"
        >
          <span class="kind-tag">{{ r.revision.content.targetRole || "待定岗位" }}</span>
          <h3 :title="r.revision.content.title">{{ r.revision.content.title }}</h3>
          <p>{{ r.revision.content.blocks.length }} 个内容块 · v{{ r.revision.number }}</p>
          <span v-if="r.outdatedBlockIds.length" class="update-badge"
            >有资料更新 · {{ r.outdatedBlockIds.length }}</span
          >
          <footer>{{ date(r.updatedAt) }}</footer>
        </button>
        <div v-if="!resumes.length" class="empty-state">
          <h2>暂无简历</h2>
          <p>新建简历，从资料库选择经历并调整岗位表达。</p>
        </div>
      </aside>
      <section v-if="editing" class="editor-panel resume-editor">
        <header class="panel-heading">
          <h2>{{ selected?.revision.content.title || "新建简历" }}</h2>
          <button aria-label="关闭简历" @click="editing = false">
            <span class="icon i-lucide-x" aria-hidden="true" />
          </button>
        </header>
        <div v-if="selected" class="tabs panel-tabs">
          <button :class="{ selected: tab === 'edit' }" @click="tab = 'edit'">编辑</button
          ><button
            v-if="selected"
            :class="{ selected: tab === 'history' }"
            @click="tab = 'history'"
          >
            历史 · {{ history.length }}</button
          ><button
            v-if="selected"
            :class="{ selected: tab === `preview` }"
            :disabled="changed"
            @click="tab = `preview`"
          >
            预览与导出</button
          ><button
            v-if="selected && jevActive"
            :class="{ selected: tab === `evaluation` }"
            :disabled="changed"
            @click="tab = `evaluation`"
          >
            Jev 评估
          </button>
        </div>
        <div v-if="tab === 'edit'" class="form-stack">
          <div class="form-row">
            <label>简历名称<input v-model="content.title" placeholder="例如：前端工程师版" /></label
            ><label>目标岗位<input v-model="content.targetRole" placeholder="目标岗位" /></label>
          </div>
          <details>
            <summary>岗位描述 JD（可选）</summary>
            <textarea
              v-model="content.jd"
              rows="5"
              placeholder="粘贴岗位要求，与个人事实分别保存"
            />
          </details>
          <div class="form-row">
            <label
              >字号<input
                v-model.number="content.fontSize"
                type="number"
                min="10"
                max="16" /></label
            ><label
              >行距<input
                v-model.number="content.lineHeight"
                type="number"
                min="1.2"
                max="2"
                step="0.1"
            /></label>
          </div>
          <div class="material-picker">
            <AppCombobox
              v-model="material"
              aria-label="选择资料"
              :options="materialOptions"
              placeholder="从资料库选材"
            /><button class="secondary" :disabled="!material" @click="addBlock(material)">
              加入简历</button
            ><button
              class="text-button"
              @click="newEntry = { kind: 'project', title: '', body: '', fields: {}, tags: [] }"
            >
              <span class="icon i-lucide-plus" aria-hidden="true" /> 新经历
            </button>
          </div>
          <article v-for="(block, index) in content.blocks" :key="block.id" class="resume-block">
            <header class="panel-heading">
              <div>
                <b>{{ entries.find((e) => e.id === block.entryId)?.revision.content.title }}</b
                ><small v-if="selected?.outdatedBlockIds.includes(block.id)" class="update-badge"
                  >有资料更新</small
                >
              </div>
              <div class="actions">
                <button :disabled="index === 0" aria-label="上移" @click="move(index, -1)">
                  <span class="icon i-lucide-arrow-up" aria-hidden="true" /></button
                ><button
                  :disabled="index === content.blocks.length - 1"
                  aria-label="下移"
                  @click="move(index, 1)"
                >
                  <span class="icon i-lucide-arrow-down" aria-hidden="true" /></button
                ><button aria-label="移除内容块" @click="content.blocks.splice(index, 1)">
                  <span class="icon i-lucide-x" aria-hidden="true" />
                </button>
              </div>
            </header>
            <label class="checkbox"><AppCheckbox v-model="block.visible" />在简历中显示</label
            ><label
              >仅修改当前岗位表达<textarea
                v-model="block.expression"
                rows="5"
                placeholder="为当前岗位突出相关经历"
              /></label
            ><RouterLink :to="`/?entry=${block.entryId}`" class="text-button"
              >更新来源资料
              <span class="icon i-lucide-arrow-up-right" aria-hidden="true" /></RouterLink
            ><span class="hint"> 更新来源后需在此确认关联更新。</span>
          </article>
          <p v-if="!content.blocks.length" class="hint">先选择一条资料，开始组合这份简历。</p>
          <footer class="editor-footer">
            <button
              v-if="selected?.outdatedBlockIds.length"
              class="secondary"
              :disabled="changed"
              @click="sync([selected.id])"
            >
              比较来源更新</button
            ><span class="hint">{{ changed ? "有尚未保存的修改" : "已保存" }}</span
            ><button class="primary" :disabled="busy || !content.title.trim()" @click="save">
              保存简历版本
            </button>
          </footer>
        </div>
        <EvaluationPanel
          v-else-if="tab === `evaluation` && selected && jevActive"
          :resume="selected"
        /><ExportPanel v-else-if="tab === `preview` && selected" :resume="selected" />
        <div v-else class="form-stack">
          <div class="form-row">
            <label
              >对比版本<AppSelect
                v-model="left"
                aria-label="对比版本"
                :options="
                  history.map((r) => ({ value: r.id, label: `版本 ${r.number} · ${r.summary}` }))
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
          <ComparePanel :before="historyText(left)" :after="historyText(right)" /><button
            class="secondary"
            @click="restore"
          >
            将左侧版本恢复为新版本
          </button>
        </div>
      </section>
    </div>
    <AppDialog v-if="pending.length" title="确认关联更新" wide @close="pending = []">
      <header class="panel-heading">
        <div>
          <h2>确认关联更新</h2>
          <p class="hint">对照事实变化，检查每份简历的岗位表达。</p>
        </div>
        <button aria-label="关闭更新比较" @click="pending = []">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </header>
      <ProposalReview :proposals="pending" @done="attempt(done)" />
    </AppDialog>
    <AppDialog v-if="newEntry" title="新经历" @close="newEntry = null">
      <header class="panel-heading">
        <h2>新经历 · 先保存到资料库</h2>
        <button aria-label="关闭新经历" @click="newEntry = null">
          <span class="icon i-lucide-x" aria-hidden="true" />
        </button>
      </header>
      <EntryForm v-model="newEntry" />
      <footer class="editor-footer">
        <button class="primary" @click="createEntry">确认资料并加入简历</button>
      </footer>
    </AppDialog>
  </div>
</template>
