<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { ComboboxItemEmits, ComboboxItemProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { ComboboxItem, useForwardPropsEmits } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<ComboboxItemProps & { class?: HTMLAttributes["class"] }>();
const emits = defineEmits<ComboboxItemEmits>();

const delegatedProps = reactiveOmit(props, "class");

const forwarded = useForwardPropsEmits(delegatedProps, emits);
</script>

<template>
  <ComboboxItem v-bind="definedProps(forwarded)" :class="cn('ui-combobox-item', props.class)">
    <slot />
  </ComboboxItem>
</template>
