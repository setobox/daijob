<script setup lang="ts">
import {
  DropdownMenuRoot,
  DropdownMenuTrigger,
  DropdownMenuPortal,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuItemIndicator,
} from "reka-ui";
import { colorMode } from "../theme";
const choices = [
  { value: "light", label: "浅色", icon: "i-lucide-sun" },
  { value: "dark", label: "深色", icon: "i-lucide-moon" },
  { value: "auto", label: "跟随系统", icon: "i-lucide-monitor" },
] as const;
</script>
<template>
  <DropdownMenuRoot>
    <DropdownMenuTrigger class="nav-link theme-trigger" aria-label="主题">
      <span class="icon i-lucide-palette" aria-hidden="true" /><span>主题</span
      ><span class="icon i-lucide-chevron-down trailing" aria-hidden="true" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="theme-menu"
        :side-offset="6"
        :collision-padding="12"
        align="start"
      >
        <DropdownMenuRadioGroup v-model="colorMode">
          <DropdownMenuRadioItem
            v-for="choice in choices"
            :key="choice.value"
            :value="choice.value"
            class="theme-option"
          >
            <span class="icon" :class="choice.icon" aria-hidden="true" />{{ choice.label
            }}<DropdownMenuItemIndicator class="trailing"
              ><span class="icon i-lucide-check" aria-hidden="true"
            /></DropdownMenuItemIndicator>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>
