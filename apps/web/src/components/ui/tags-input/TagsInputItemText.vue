<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { TagsInputItemTextProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { TagsInputItemText, useForwardProps } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<TagsInputItemTextProps & { class?: HTMLAttributes["class"] }>();

const delegatedProps = reactiveOmit(props, "class");

const forwardedProps = useForwardProps(delegatedProps);
</script>

<template>
  <TagsInputItemText
    v-bind="definedProps(forwardedProps)"
    :class="cn('ui-tags-input-item-text', props.class)"
  />
</template>
