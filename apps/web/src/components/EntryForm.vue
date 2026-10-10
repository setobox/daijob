<script setup lang="ts">
import { computed } from "vue";
import { entryKinds, kindLabels, type EntryContent } from "@daijob/core/contracts";
import AppSelect from "./AppSelect.vue";
import TagInput from "./TagInput.vue";
const model = defineModel<EntryContent>({ required: true });
const kindOptions = entryKinds.map((kind) => ({ value: kind, label: kindLabels[kind] }));
const standardFields = computed(() =>
  model.value.kind === "basic"
    ? ["姓名", "邮箱", "电话", "所在地", "个人主页"]
    : model.value.kind === "skill"
      ? ["技能方向", "使用年限"]
      : model.value.kind === "education"
        ? ["学校", "专业", "学历", "开始时间", "结束时间"]
        : ["组织", "角色", "开始时间", "结束时间"],
);
const fields = computed(() => [
  ...new Set([...standardFields.value, ...Object.keys(model.value.fields)]),
]);
</script>
<template>
  <div class="form-stack">
    <div class="form-row">
      <label>分类<AppSelect v-model="model.kind" aria-label="分类" :options="kindOptions" /></label
      ><label class="grow"
        >标题<input v-model="model.title" placeholder="例如：商城小程序" maxlength="200"
      /></label>
    </div>
    <div class="field-grid">
      <label v-for="field in fields" :key="field"
        >{{ field
        }}<input
          v-model="model.fields[field]"
          :placeholder="field.includes('时间') ? '例如 2023.06 / 至今' : '选填'"
      /></label>
    </div>
    <label
      >经历与细节<textarea
        v-model="model.body"
        rows="9"
        placeholder="记录真实的背景、你负责的工作、技术选择和成果。这里不用局限于简历的篇幅。"
      ></textarea>
    </label>
    <TagInput v-model="model.tags" />
    <p class="hint">未知信息可以留空。资料是事实的来源，岗位表达在简历中单独调整。</p>
  </div>
</template>
