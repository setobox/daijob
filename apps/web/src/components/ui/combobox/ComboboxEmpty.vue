<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { ComboboxEmptyProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { ComboboxEmpty } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<ComboboxEmptyProps & { class?: HTMLAttributes["class"] }>();

const delegatedProps = reactiveOmit(props, "class");
</script>

<template>
  <ComboboxEmpty
    v-bind="definedProps(delegatedProps)"
    :class="cn('ui-combobox-empty', props.class)"
  >
    <slot />
  </ComboboxEmpty>
</template>
