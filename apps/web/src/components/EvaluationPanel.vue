<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useIntervalFn } from "@vueuse/core";
import type { ResumeView, EvaluationResult, Task } from "@daijob/core/contracts";
import { api, json, attempt, date } from "../api";
const props = defineProps<{ resume: ResumeView }>();
const results = ref<(EvaluationResult & { stale: boolean })[]>([]);
const task = ref<Task | null>(null);
async function load() {
  results.value = await api(`/resumes/${props.resume.id}/evaluations`);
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
  800,
  { immediate: false },
);
async function start() {
  await attempt(async () => {
    task.value = await api<Task>(
      `/resumes/${props.resume.id}/evaluations`,
      json("POST", { baseRevisionId: props.resume.revisionId }),
    );
    poll();
  });
}
onMounted(() => attempt(load));
</script>
<template>
  <div class="form-stack">
    <h3>Jev 分项评估</h3>
    <p class="hint">
      事实支撑衡量现有资料是否提供证据；资料不足不代表缺少能力。评估只返回结构化判断，文字建议由
      助手另行生成。
    </p>
    <div class="actions">
      <button class="primary" :disabled="task?.status === 'running'" @click="start">
        {{ task?.status === "error" ? "重试评估" : "开始评估" }}</button
      ><button
        v-if="task?.status === 'running'"
        class="secondary"
        @click="
          attempt(async () => {
            await api(`/tasks/${task!.id}/cancel`, json('POST', {}));
          })
        "
      >
        取消</button
      ><span v-if="task" role="status">{{ task.message }}</span>
    </div>
    <article v-for="r in results" :key="r.id" class="settings-card">
      <header class="panel-heading">
        <div>
          <h3>{{ r.model }}</h3>
          <small class="hint">{{ date(r.createdAt) }} · 规则 v{{ r.rubricVersion }}</small>
        </div>
        <span v-if="r.stale" class="update-badge">资料已变化 · 评估已过期</span>
      </header>
      <div v-for="(item, i) in r.results" :key="i" class="evaluation-row">
        <b>{{ item.label }}</b>
        <div>
          <strong>{{ item.score.toFixed(2) }} / 3</strong
          ><span class="hint"> · 置信信息 {{ (item.confidence * 100).toFixed(1) }}%</span>
        </div>
        <meter min="0" max="3" :value="item.score" />
        <details>
          <summary>查看等级与概率</summary>
          <p v-for="(label, key) in item.legend" :key="key">
            {{ key }} · {{ label }}：{{ ((item.probabilities[key] ?? 0) * 100).toFixed(1) }}%
          </p>
        </details>
      </div>
      <RouterLink
        :to="`/agent?resume=${resume.id}&prompt=${encodeURIComponent('请根据个人资料和岗位要求分析简历，提出表达改进建议，区分证据与需要补充的信息。')}`"
        class="button secondary"
        >让助手生成文字建议 <span class="icon i-lucide-arrow-up-right" aria-hidden="true"
      /></RouterLink>
    </article>
  </div>
</template>
