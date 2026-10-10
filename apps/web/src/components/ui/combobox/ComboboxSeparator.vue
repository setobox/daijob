<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { ComboboxSeparatorProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { ComboboxSeparator } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<ComboboxSeparatorProps & { class?: HTMLAttributes["class"] }>();

const delegatedProps = reactiveOmit(props, "class");
</script>

<template>
  <ComboboxSeparator
    v-bind="definedProps(delegatedProps)"
    :class="cn('ui-combobox-separator', props.class)"
  >
    <slot />
  </ComboboxSeparator>
</template>
