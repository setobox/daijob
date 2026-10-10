<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useIntervalFn } from "@vueuse/core";
import type { ResumeView, ExportSnapshot, Task } from "@daijob/core/contracts";
import { api, json, attempt, date } from "../api";
const props = defineProps<{ resume: ResumeView }>();
const snapshots = ref<ExportSnapshot[]>([]);
const note = ref("");
const task = ref<Task | null>(null);
async function load() {
  snapshots.value = await api<ExportSnapshot[]>(`/resumes/${props.resume.id}/exports`);
}
const { pause, resume: poll } = useIntervalFn(
  () =>
    attempt(async () => {
      if (!task.value) return;
      task.value = await api<Task>(`/tasks/${task.value.id}`);
      if (task.value.status !== "running") {
        pause();
        await load();
      }
    }),
  700,
  { immediate: false },
);
async function start() {
  await attempt(async () => {
    task.value = await api<Task>(
      `/resumes/${props.resume.id}/exports`,
      json("POST", { baseRevisionId: props.resume.revisionId, note: note.value }),
    );
    poll();
  });
}
async function cancel() {
  if (task.value)
    await attempt(async () => {
      await api(`/tasks/${task.value!.id}/cancel`, json("POST", {}));
    });
}
onMounted(() => attempt(load));
</script>
<template>
  <div class="form-stack">
    <p class="hint">预览和导出使用相同模板。导出时固定资料版本，历史下载始终返回原文件。</p>
    <label
      >投递备注<input v-model="note" placeholder="公司 · 岗位（可选）" maxlength="500"
    /></label>
    <div class="actions">
      <button class="primary" :disabled="task?.status === 'running'" @click="start">导出 PDF</button
      ><button v-if="task?.status === 'running'" class="secondary" @click="cancel">取消导出</button
      ><span v-if="task" role="status"
        >{{ task.message }} {{ task.status === "running" ? `${task.progress}%` : "" }}</span
      >
    </div>
    <iframe
      :key="resume.revisionId"
      :src="`/api/resumes/${resume.id}/preview`"
      title="中文简历预览"
      class="resume-preview"
      sandbox="allow-same-origin"
    />
    <h3>导出记录</h3>
    <p v-if="!snapshots.length" class="hint">尚无导出记录。</p>
    <article v-for="s in snapshots" :key="s.id" class="export-row">
      <div>
        <b>{{ s.note || s.content.title }}</b
        ><small>{{ date(s.createdAt) }} · 模板 v{{ s.templateVersion }}</small>
      </div>
      <a :href="`/api/exports/${s.id}/download`" class="button secondary">下载原文件</a>
    </article>
  </div>
</template>
