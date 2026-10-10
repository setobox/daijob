<script setup lang="ts">
import { computed, ref } from "vue";
import {
  Combobox,
  ComboboxAnchor,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxTrigger,
} from "./ui/combobox";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  options: { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
}>();
const model = defineModel<string>({ required: true });
const query = ref("");
const open = ref(false);
const filtered = computed(() =>
  props.options.filter((option) =>
    option.label.toLocaleLowerCase().includes(query.value.toLocaleLowerCase()),
  ),
);
const display = (value: unknown) =>
  props.options.find((option) => option.value === value)?.label ?? "";
</script>
<template>
  <Combobox
    v-model="model"
    v-model:open="open"
    :disabled="disabled"
    :ignore-filter="true"
    class="app-combobox"
    @update:open="query = ''"
  >
    <ComboboxAnchor class="combobox-control">
      <ComboboxInput
        v-bind="$attrs"
        :display-value="display"
        :placeholder="placeholder ?? '搜索并选择'"
        @update:model-value="query = $event"
      />
      <ComboboxTrigger :disabled="disabled" aria-label="展开选项"
        ><span class="icon i-lucide-chevron-down" aria-hidden="true"
      /></ComboboxTrigger>
    </ComboboxAnchor>
    <ComboboxList :collision-padding="12" :side-offset="6">
      <ComboboxEmpty>没有匹配的资料</ComboboxEmpty>
      <ComboboxItem v-for="option in filtered" :key="option.value" :value="option.value">
        <span class="option-text">{{ option.label }}</span
        ><ComboboxItemIndicator
          ><span class="icon i-lucide-check" aria-hidden="true"
        /></ComboboxItemIndicator>
      </ComboboxItem>
    </ComboboxList>
  </Combobox>
</template>
