import { test, expect } from "vite-plus/test";
import { Store, Entries, Resumes, SettingsService, Retrieval, defaults } from "@daijob/core";
import { Jev, Evaluations } from "../src/jev.js";
import { Tasks } from "../src/tasks.js";
const answer = {
  type: "score",
  score: 2.5,
  confidence: 0.7,
  probabilities: { "0": 0, "1": 0, "2": 0.5, "3": 0.5 },
  legend: { "0": "无", "1": "少量", "2": "部分", "3": "充分" },
};
test("Jev is opt-in, successful evaluation records actual model and stale inputs", async () => {
  const store = new Store(":memory:");
  const entries = new Entries(store);
  const resumes = new Resumes(store, entries);
  const settings = new SettingsService(store);
  const tasks = new Tasks(store);
  let calls = 0;
  const fetcher: typeof fetch = async (_url, options) => {
    calls++;
    if (typeof options?.body !== "string") throw new Error("Expected a JSON request body");
    const input = JSON.parse(options.body) as {
      questions: Record<string, unknown>;
      state: { resume?: { blocks: { visible: boolean }[] } };
    };
    if (input.state.resume)
      expect(input.state.resume.blocks).toEqual([expect.objectContaining({ visible: true })]);
    return Response.json({
      model: "jev-test-actual",
      answers: Object.fromEntries(Object.keys(input.questions).map((key) => [key, answer])),
    });
  };
  const jev = new Jev(settings, fetcher);
  const rag = new Retrieval(store, entries, resumes, () => null, jev);
  const evaluations = new Evaluations(store, entries, resumes, tasks, jev);
  const entry = entries.create({ kind: "project", title: "商城", body: "支付接口" });
  const resume = resumes.create({
    title: "前端",
    targetRole: "前端",
    jd: "支付接口\nVue",
    blocks: [
      {
        id: "b",
        entryId: entry.id,
        revisionId: entry.revisionId,
        expression: "支付接口设计",
        visible: true,
      },
      {
        id: "hidden",
        entryId: entry.id,
        revisionId: entry.revisionId,
        expression: "隐藏的表达，不进入评估",
        visible: false,
      },
    ],
  });
  await rag.search("支付");
  expect(calls).toBe(0);
  expect(() => evaluations.start(resume.id, resume.revisionId)).toThrow("未启用");
  settings.save({ ...defaults, jev: { ...defaults.jev, apiKey: "test", enabled: false } });
  await rag.search("支付");
  expect(calls).toBe(0);
  settings.save({ ...defaults, jev: { ...defaults.jev, enabled: true } });
  expect((await rag.search("支付")).reranked).toBe(true);
  expect(calls).toBe(1);
  const task = evaluations.start(resume.id, resume.revisionId);
  await expect.poll(() => tasks.get(task.id).status).toBe("completed");
  const result = evaluations.list(resume.id)[0]!;
  expect(result.model).toBe("jev-test-actual");
  expect(result.results).toHaveLength(5);
  expect(result.results[0]?.score).toBe(2.5);
  expect(result.stale).toBe(false);
  entries.save(entry.id, {
    baseRevisionId: entry.revisionId,
    content: { ...entry.revision.content, body: "支付与退款" },
  });
  expect(evaluations.list(resume.id)[0]?.stale).toBe(true);
  settings.save({ ...defaults, jev: { ...defaults.jev, enabled: false } });
  const count = calls;
  expect((await rag.search("退款")).reranked).toBe(false);
  expect(calls).toBe(count);
  await tasks.close();
  store.close();
});
test.each([401, 429, 529, 200])(
  "Jev %s failures recover baseline retrieval without fake scores",
  async (status) => {
    const store = new Store(":memory:");
    const entries = new Entries(store);
    const resumes = new Resumes(store, entries);
    const settings = new SettingsService(store);
    settings.save({ ...defaults, jev: { ...defaults.jev, enabled: true, apiKey: "test" } });
    let calls = 0;
    const jev = new Jev(settings, async () => {
      calls++;
      return Response.json({ incomplete: true }, { status });
    });
    const rag = new Retrieval(store, entries, resumes, () => null, jev);
    entries.create({ kind: "project", title: "支付", body: "支付接口" });
    const result = await rag.search("支付");
    expect(result.passages).toHaveLength(1);
    expect(result.reranked).toBe(false);
    expect(result.notice).toContain("未完成 Jev 重排");
    expect(calls).toBe(status === 429 || status === 529 ? 3 : 1);
    expect(store.db.prepare("SELECT * FROM records WHERE kind='evaluation'").all()).toHaveLength(0);
    store.close();
  },
);
test("Jev timeouts and cancelled requests do not create scores", async () => {
  const store = new Store(":memory:");
  const settings = new SettingsService(store);
  settings.save({ ...defaults, jev: { ...defaults.jev, enabled: true, apiKey: "test" } });
  const jev = new Jev(
    settings,
    async (_url, options) =>
      new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => reject(new Error("timeout")), {
          once: true,
        });
      }),
    5,
  );
  await expect(
    jev.judge(
      {},
      { q: { type: "score", instructions: "test", criteria: ["0", "1", "2", "3"] } },
      new AbortController().signal,
    ),
  ).rejects.toThrow("超时");
  store.close();
});
