import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: [
      "apps/*/{src,tests}/**/*.{test,spec}.{ts,tsx}",
      "packages/*/{src,tests}/**/*.{test,spec}.{ts,tsx}",
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  fmt: { ignorePatterns: ["DAIJOB 设计对话.md"] },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
  },
});
