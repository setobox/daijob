<!-- Adapted from shadcn-vue (MIT): theme styles and Iconify icons. -->
<script setup lang="ts">
import type { TagsInputInputProps } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { reactiveOmit } from "@vueuse/core";
import { TagsInputInput, useForwardProps } from "reka-ui";
import { cn, definedProps } from "../../../lib/utils";

const props = defineProps<TagsInputInputProps & { class?: HTMLAttributes["class"] }>();

const delegatedProps = reactiveOmit(props, "class");

const forwardedProps = useForwardProps(delegatedProps);
</script>

<template>
  <TagsInputInput
    v-bind="definedProps(forwardedProps)"
    :class="cn('ui-tags-input-input', props.class)"
  />
</template>
