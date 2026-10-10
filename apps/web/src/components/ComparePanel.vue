<script setup lang="ts">
defineProps<{ before: string; after: string; beforeLabel?: string; afterLabel?: string }>();
</script>
<template>
  <div class="compare-grid">
    <section>
      <h4>{{ beforeLabel || "修改前" }}</h4>
      <pre
        class="diff-before"
      ><span v-for="(line,i) in before.split('\n')" :key="i" :class="{removed:line && !after.split('\n').includes(line)}">{{line || ' '}}<br></span></pre>
    </section>
    <section>
      <h4>{{ afterLabel || "修改后" }}</h4>
      <pre
        class="diff-after"
      ><span v-for="(line,i) in after.split('\n')" :key="i" :class="{added:line && !before.split('\n').includes(line)}">{{line || ' '}}<br></span></pre>
    </section>
  </div>
</template>
