<script setup lang="ts">
import { CheckboxRoot, CheckboxIndicator } from "reka-ui";
import { computed } from "vue";
const model = defineModel<boolean | undefined>({ required: true });
const checked = computed({
  get: () => model.value ?? false,
  set: (value: boolean | "indeterminate") => {
    model.value = value === true;
  },
});
</script>
<template>
  <!-- @vue-generic {boolean} -->
  <CheckboxRoot v-model="checked" class="ui-checkbox"
    ><CheckboxIndicator><span class="icon i-lucide-check" aria-hidden="true" /></CheckboxIndicator
  ></CheckboxRoot>
</template>
