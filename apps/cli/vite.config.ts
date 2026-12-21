import { defineConfig } from "vite-plus";
export default defineConfig({
  pack: {
    entry: ["src/index.ts"],
    format: "esm",
    platform: "node",
    target: "node22",
    deps: {
      alwaysBundle: [/^@daijob\//, /^@hono\//, /^hono(?:\/|$)/],
      neverBundle: ["playwright-core"],
    },
    copy: { from: "../web/dist", to: "dist", rename: "web" },
    outExtensions: () => ({ js: ".mjs" }),
  },
  run: {
    tasks: {
      build: {
        command: "vp pack",
        dependsOn: ["@daijob/server#build", "@daijob/web#build"],
      },
    },
  },
});
