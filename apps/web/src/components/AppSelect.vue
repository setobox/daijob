<script setup lang="ts" generic="T extends string">
import { computed } from "vue";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  options: { value: T; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}>();
const model = defineModel<T>({ required: true });
// Reka reserves the empty string for clearing selection. IDs are UUIDs or enum values.
const empty = "__daijob_empty__";
const selection = computed({
  get: () => model.value || empty,
  set: (value: string) => {
    model.value = (value === empty ? "" : value) as T;
  },
});
</script>
<template>
  <Select v-model="selection" :disabled="props.disabled">
    <SelectTrigger v-bind="$attrs"
      ><SelectValue :placeholder="placeholder ?? '请选择'"
    /></SelectTrigger>
    <SelectContent position="popper" :side-offset="6" :collision-padding="12">
      <SelectItem v-for="option in options" :key="option.value" :value="option.value || empty">{{
        option.label
      }}</SelectItem>
    </SelectContent>
  </Select>
</template>
