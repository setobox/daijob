<script setup lang="ts">
import {
  DialogRoot,
  DialogPortal,
  DialogOverlay,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "reka-ui";
defineProps<{ title: string; wide?: boolean }>();
defineEmits<{ close: [] }>();
const returnFocus = document.activeElement;
function restoreFocus(event: Event) {
  event.preventDefault();
  if (returnFocus instanceof HTMLElement && returnFocus.isConnected) returnFocus.focus();
}
</script>
<template>
  <DialogRoot :open="true" @update:open="!$event && $emit('close')">
    <DialogPortal
      ><DialogOverlay class="modal-backdrop" /><DialogContent
        class="modal"
        :class="{ wide }"
        @interact-outside.prevent
        @close-auto-focus="restoreFocus"
      >
        <DialogTitle class="sr-only">{{ title }}</DialogTitle
        ><DialogDescription class="sr-only">{{ title }}，可按 Escape 关闭。</DialogDescription
        ><slot /> </DialogContent
    ></DialogPortal>
  </DialogRoot>
</template>
