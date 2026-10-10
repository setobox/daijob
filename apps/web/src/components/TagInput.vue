<script setup lang="ts">
import { ref, useId } from "vue";
import {
  TagsInput,
  TagsInputInput,
  TagsInputItem,
  TagsInputItemDelete,
  TagsInputItemText,
} from "./ui/tags-input";
const model = defineModel<string[]>({ required: true });
const id = useId();
const error = ref("");
function update(values: unknown[]) {
  const tags: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const tag = value.trim();
    if (!tag || tags.some((item) => item.toLocaleLowerCase() === tag.toLocaleLowerCase())) continue;
    if (tag.length > 80 || tags.length >= 40) {
      error.value = "最多 40 个标签，每个标签不超过 80 个字符。";
      continue;
    }
    tags.push(tag);
  }
  model.value = tags;
}
</script>
<template>
  <div class="tag-field">
    <label :for="id">标签</label>
    <TagsInput
      :id="id"
      :model-value="model"
      :convert-value="(value: string) => value.trim()"
      :delimiter="/[、,，;；\n]/"
      :max="40"
      add-on-blur
      add-on-paste
      add-on-tab
      @update:model-value="update"
      @remove-tag="error = ''"
      @invalid="error = '标签已存在或已达到 40 个上限。'"
    >
      <TagsInputItem v-for="tag in model" :key="tag" :value="tag">
        <TagsInputItemText>{{ tag }}</TagsInputItemText
        ><TagsInputItemDelete :aria-labelledby="undefined" :aria-label="`删除标签 ${tag}`" />
      </TagsInputItem>
      <TagsInputInput
        placeholder="输入后按回车"
        :max-length="80"
        :aria-describedby="`${id}-hint`"
        @input="error = ''"
      />
    </TagsInput>
    <p
      :id="`${id}-hint`"
      :class="error ? 'field-error' : 'hint'"
      :role="error ? 'alert' : undefined"
    >
      {{ error || "可粘贴以逗号或顿号分隔的标签。" }}
    </p>
  </div>
</template>
