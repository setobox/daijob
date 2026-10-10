<script setup lang="ts">
import AppCheckbox from "./AppCheckbox.vue";
import { ref, watch } from "vue";
import type { ChangeProposal, EntryRevision, EntryContent } from "@daijob/core/contracts";
import { api, json, attempt, clone, notice } from "../api";
import ComparePanel from "./ComparePanel.vue";
import EntryForm from "./EntryForm.vue";
const props = defineProps<{ proposals: ChangeProposal[] }>();
const emit = defineEmits<{ done: [] }>();
const sources = ref<Record<string, EntryRevision>>({});
const expressions = ref<Record<string, string>>({});
const contents = ref<Record<string, EntryContent>>({});
const checked = ref<Record<string, boolean>>({});
const text = (r?: EntryRevision) =>
  r
    ? [
        r.content.title,
        ...Object.entries(r.content.fields).map(([k, v]) => `${k}：${v}`),
        r.content.body,
      ].join("\n")
    : "";
watch(
  () => props.proposals,
  async (proposals) => {
    await attempt(async () => {
      for (const p of proposals) {
        expressions.value[p.id] = p.expression ?? "";
        if (p.content) contents.value[p.id] = clone(p.content);
        checked.value[p.id] = !p.needsReview;
        const history = await api<EntryRevision[]>(`/entries/${p.entryId}/history`);
        for (const r of history) sources.value[r.id] = r;
      }
    });
  },
  { immediate: true },
);
async function accept(ids: string[]) {
  await attempt(async () => {
    await api(
      "/proposals/accept",
      json(
        "POST",
        ids.map((id) => ({
          id,
          ...(contents.value[id]
            ? { content: contents.value[id] }
            : { expression: expressions.value[id] }),
        })),
      ),
    );
    notice.value = "已确认更新，并保存了新版本。";
    emit("done");
  });
}
async function reject(id: string) {
  await attempt(async () => {
    await api(`/proposals/${id}/reject`, json("POST", {}));
    emit("done");
  });
}
</script>
<template>
  <div class="proposal-list">
    <article v-for="p in proposals" :key="p.id" class="proposal-card">
      <header class="panel-heading">
        <div>
          <span class="kind-tag">{{ p.kind === "sync" ? "关联资料更新" : "AI 修改建议" }}</span>
          <h3>{{ sources[p.baseRevisionId]?.content.title }}</h3>
        </div>
        <RouterLink :to="`/?entry=${p.entryId}`"
          >查看来源 <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
        /></RouterLink>
      </header>
      <ComparePanel
        :before="text(sources[p.baseRevisionId])"
        :after="
          p.kind === 'sync'
            ? text(sources[p.targetRevisionId ?? ''])
            : p.content
              ? [
                  p.content.title,
                  ...Object.entries(p.content.fields).map(([k, v]) => `${k}：${v}`),
                  p.content.body,
                ].join('\n')
              : ''
        "
      /><template v-if="p.kind === 'sync'"
        ><label
          >当前岗位表达
          <pre>{{ p.beforeExpression }}</pre></label
        ><label>确认后的岗位表达<textarea v-model="expressions[p.id]" rows="5" /></label
        ><label v-if="p.needsReview" class="checkbox banner warning"
          ><AppCheckbox
            v-model="checked[p.id]"
          />来源正文有变化。请调整岗位表达，或确认保留现有表达。</label
        ></template
      ><EntryForm v-else-if="contents[p.id]" v-model="contents[p.id]!" />
      <footer class="actions">
        <button class="text-button" @click="reject(p.id)">忽略这项</button
        ><button class="primary" :disabled="!checked[p.id]" @click="accept([p.id])">
          确认这项
        </button>
      </footer>
    </article>
    <footer v-if="proposals.length > 1" class="editor-footer">
      <p class="hint">整批校验版本；其中一项有冲突时均不写入。</p>
      <button
        class="primary"
        :disabled="proposals.some((p) => !checked[p.id])"
        @click="accept(proposals.map((p) => p.id))"
      >
        批量确认 {{ proposals.length }} 项
      </button>
    </footer>
  </div>
</template>
