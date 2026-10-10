import { test, expect } from "vite-plus/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { createApp } from "../src/app.js";
test("Agent validates citations, creates unconfirmed proposals, handles cancellation and incomplete results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "daijob-agent-"));
  let mode = "valid";
  const ctx = await createApp({
    dataDir: dir,
    model: {
      async generate(_system, prompt, signal) {
        if (mode === "bad") return '{"answer":';
        if (mode === "cancel") {
          await setTimeout(10000, undefined, { signal });
        }
        const input = JSON.parse(prompt) as {
          passages: { id: string }[];
          editable: { id: string; entryId: string };
        };
        return JSON.stringify({
          answer: "可以突出支付流程设计 [1]。",
          citations: [input.passages[0]!.id],
          proposals: [
            {
              entryId: input.editable.entryId,
              revisionId: input.editable.id,
              body: "负责支付流程设计与实现。",
            },
          ],
        });
      },
    },
  });
  try {
    const entry = ctx.entries.create({ kind: "project", title: "商城", body: "支付流程设计" });
    const s = ctx.agent.create();
    const wait = async (id: string) => {
      for (let i = 0; i < 100 && ctx.tasks.get(id).status === "running"; i++) await setTimeout(10);
      return ctx.tasks.get(id);
    };
    const task = ctx.agent.send(s.id, "改写支付项目", entry.id);
    expect((await wait(task.id)).status).toBe("completed");
    expect(ctx.entries.get(entry.id).revisionId).toBe(entry.revisionId);
    const p = ctx.proposals.list()[0]!;
    expect(p.status).toBe("pending");
    ctx.proposals.accept([{ id: p.id }]);
    expect(ctx.entries.get(entry.id).revision.content.body).toBe("负责支付流程设计与实现。");
    mode = "bad";
    expect((await wait(ctx.agent.send(s.id, "改写支付项目", entry.id).id)).status).toBe("error");
    expect(ctx.proposals.list()).toHaveLength(1);
    mode = "cancel";
    const cancelled = ctx.agent.send(s.id, "改写支付项目", entry.id);
    ctx.tasks.cancel(cancelled.id);
    expect((await wait(cancelled.id)).status).toBe("cancelled");
    expect(ctx.proposals.list()).toHaveLength(1);
    const unanswered = ctx.agent.send(s.id, "量子物理实验");
    expect((await wait(unanswered.id)).status).toBe("completed");
    expect(ctx.agent.get(s.id).messages.at(-1)?.text).toContain("没有找到");
    const publicConfig = await ctx.app.inject({ url: "http://127.0.0.1:4317/api/settings" });
    expect(publicConfig.body).not.toContain('"apiKey"');
    expect(ctx.settings.public().jev.active).toBe(false);
  } finally {
    await ctx.app.close();
    await rm(dir, { recursive: true, force: true });
  }
});
