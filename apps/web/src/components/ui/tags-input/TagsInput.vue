<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { TagsInputRootEmits, TagsInputRootProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { TagsInputRoot, useForwardPropsEmits } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<TagsInputRootProps & { class?: HTMLAttributes["class"] }>();
const emits = defineEmits<TagsInputRootEmits>();

const delegatedProps = reactiveOmit(props, "class");

const forwarded = useForwardPropsEmits(delegatedProps, emits);
</script>

<template>
  <TagsInputRoot v-bind="definedProps(forwarded)" :class="cn('ui-tags-input', props.class)">
    <slot />
  </TagsInputRoot>
</template>
