import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    printWidth: 100,
    tabWidth: 2,
    useTabs: false,
    semi: true,
    singleQuote: false,
    trailingComma: "all",
    endOfLine: "lf",
  },
  test: {
    include: [
      "tools/**/*.test.ts",
      "apps/*/{src,tests}/**/*.{test,spec}.{ts,tsx}",
      "packages/*/{src,tests}/**/*.{test,spec}.{ts,tsx}",
    ],
  },
  staged: {
    "*": "vp check --fix",
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "typescript/no-explicit-any": "error",
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "no-debugger": "error",
      "no-console": "error",
      "vitest/no-focused-tests": "error",
    },
    overrides: [
      {
        files: ["apps/*/src/**/*.{ts,tsx}", "tools/**/*.ts"],
        rules: { "typescript/no-non-null-assertion": "error" },
      },
      {
        files: ["apps/web/src/**/*.{ts,tsx}"],
        rules: {
          "no-restricted-imports": [
            "error",
            { paths: ["@daijob/core", "@daijob/server", "@daijob/core/testing"] },
          ],
        },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: true,
    tasks: {
      "release:prepare": { command: "node tools/release.ts prepare", cache: false },
      "release:check": { command: "node tools/release.ts check", cache: false },
    },
  },
});
