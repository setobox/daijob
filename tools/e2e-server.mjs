import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolve } from "node:path";
import { createApp } from "../apps/server/dist/app.mjs";
const directory = await mkdtemp(join(tmpdir(), "daijob-e2e-"));
const { app } = await createApp({
  dataDir: directory,
  port: 4397,
  webDir: resolve("apps/web/dist"),
  model: {
    async generate(_system, prompt) {
      const input = JSON.parse(prompt);
      return JSON.stringify({
        answer: "可以突出 Vue 支付流程设计 [1]。下面的修改等待确认。",
        citations: [input.passages[0].id],
        proposals: input.editable
          ? [
              {
                entryId: input.editable.entryId,
                revisionId: input.editable.id,
                body: "负责使用 Vue 设计并实现支付流程。",
              },
            ]
          : [],
      });
    },
  },
});
await app.listen({ host: "127.0.0.1", port: 4397 });
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await app.close();
  await rm(directory, { recursive: true, force: true });
  process.exit(0);
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
