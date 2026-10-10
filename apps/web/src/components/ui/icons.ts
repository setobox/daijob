import { defineComponent, h } from "vue";

function icon(className: string) {
  return defineComponent({
    setup: () => () => h("span", { class: ["icon", className], "aria-hidden": "true" }),
  });
}
export const Check = icon("i-lucide-check");
export const ChevronDown = icon("i-lucide-chevron-down");
export const ChevronUp = icon("i-lucide-chevron-up");
export const X = icon("i-lucide-x");
