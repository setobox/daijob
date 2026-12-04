import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { act } from "react";
import { render, cleanup } from "ink-testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import stringWidth from "string-width";
import { App } from "./app.tsx";
import { commands } from "./commands.ts";
import { ProfileStore } from "@daijob/core";
import type { MouseEvent } from "./mouse.ts";
import { workspaceLayout } from "./layout.ts";
import type { Clipboard } from "./clipboard.ts";
import type { ConnectionProbe } from "@daijob/core";
import type { ProviderStream } from "@daijob/core";
import { describeContent } from "@daijob/core";
import type { SourceCitation } from "@daijob/core";
import { prepareReview, reviewInteraction } from "@daijob/core";
import {
  prepareRequirements,
  requirementsInteraction,
  requirementText,
  type Requirement,
} from "@daijob/core";
import { answerQuestion, visitQuestion } from "@daijob/core";
import { suggestionBefore, suggestionsInteraction, type Suggestion } from "@daijob/core";
function followupUiFixture() {
  const text = "Vue Docker";
  const job = store.createJob("补充岗位", {
    text,
    material: [{ kind: "text", text, importMethod: "typed" }],
    transcriptions: [],
  });
  const docs = store.requirementDocuments(job);
  const requirements = prepareRequirements(
    job,
    docs,
    ["Vue", "Docker"].map((term, i) => ({
      id: i ? "docker" : "vue",
      text: term,
      category: "required",
      basis: "explicit",
      reason: "原文",
      citations: [{ document: docs[0]!.ref, start: i ? 4 : 0, end: i ? 10 : 3, quote: term }],
    })),
    [],
  );
  let panel = requirementsInteraction(requirements);
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, { kind: "change", decision: "accept", text: q.after });
  panel = visitQuestion(panel, panel.plan.questions.length);
  store.submitRequirementsReview(
    store.saveSession({
      ...store.openJobSession(job.id),
      requirementsReview: requirements,
      interaction: panel,
    }),
    requirements.revision,
  );
  const current = store.getJob(job.id)!;
  const fact = store.saveManual({
    type: "project",
    name: "中文页面👩‍💻",
    contribution: "使用 Vue 开发页面",
  });
  const item: Suggestion = {
    id: "vue",
    kind: "expression",
    requirements: ["vue"],
    facts: [{ id: fact.id, revision: fact.revision }],
    sources: fact.sources,
    before: suggestionBefore([fact]),
    after: "使用 Vue 开发页面",
    claim: "practice",
    reason: "本人实践",
    support: "supported",
  };
  const review = store.prepareJobSuggestions(
    { id: current.id, revision: current.revision },
    {
      kind: "job-suggestions",
      text: "建议",
      items: [item, { ...item, id: "exclude" }],
      questions: [{ id: "gap", requirements: ["docker"], text: "请补充 Docker 个人实践" }],
    },
    [fact],
  );
  panel = suggestionsInteraction(review);
  panel = answerQuestion(panel, "suggestion/vue", {
    kind: "change",
    decision: "edit",
    text: "使用 Vue 完成页面开发",
  });
  panel = answerQuestion(panel, "suggestion/exclude", {
    kind: "change",
    decision: "exclude",
    text: "",
  });
  const session = store.saveSession({
    ...store.openJobSession(job.id),
    suggestionReview: review,
    interaction: panel,
  });
  return { job: current, fact, review, session };
}
async function enterFollowup(app: Awaited<ReturnType<typeof screen>>) {
  await chooseCommand(app, "jobs");
  await clickText(app, "补充岗位");
  await chooseCommand(app, "followup");
  await app.key("\r");
  await app.key(paste("我负责平台项目的 Docker 部署"));
  await app.key("\r");
}
it("P2.6 collects, discusses, confirms facts and refreshes suggestions while preserving unchanged choices", async () => {
  const f = followupUiFixture();
  requirementsProvider();
  const { id: _id, revision, ...config } = store.getProvider()!;
  store.saveProvider({ ...config, sendingScope: "profile-without-contacts" }, revision);
  let calls = 0;
  const stream: ProviderStream = async function* (request) {
    calls++;
    if (request.purpose === "job-suggestions") {
      const docker = request.facts.find(
        (fact) => fact.content.type === "project" && fact.content.name === "平台",
      )!;
      expect(docker).toBeDefined();
      expect(store.searchFacts({ query: "Docker" }).items).toHaveLength(1);
      yield {
        type: "result",
        result: {
          kind: "job-suggestions",
          text: "重建建议",
          questions: [],
          items: [
            ...f.review.items,
            {
              ...f.review.items[0]!,
              id: "docker",
              requirements: ["docker"],
              facts: [{ id: docker.id, revision: docker.revision }],
              sources: docker.sources,
              before: suggestionBefore([docker]),
              after: "本人负责 Docker 部署",
            },
          ],
        },
      };
      return;
    }
    expect(request.purpose).toBe("profile-plan");
    const flow = store.getSession(f.job.sessionId)!.jobFollowup!;
    const source = flow.sources[0]!;
    const after = {
      type: "project" as const,
      name: "平台",
      contribution: calls === 1 ? "我负责 Docker 部署" : "我负责平台项目的 Docker 部署",
    };
    yield {
      type: "result",
      result: {
        kind: "profile-plan",
        text: "请核对补充事实",
        questions: [],
        changes: [
          {
            id: "docker-fact",
            target: "profile",
            before: "",
            reason: "本人补充",
            support: "supported",
            change: {
              type: "create",
              targetId: "docker-project",
              after,
              sources: [
                {
                  source: { id: source.id, revision: source.revision },
                  start: 0,
                  end: source.text.length,
                  quote: source.text,
                },
              ],
            },
          },
        ],
      },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await app.resize(100, 30);
  await enterFollowup(app);
  captureFrame(app, "followup-answers-dark", 100, 30);
  await clickText(app, "整理补充事实候选");
  expect(calls).toBe(1);
  expect(store.listFacts()).toEqual([f.fact]);
  await clickText(app, "接受建议");
  await app.key("\u001b[D");
  await clickText(app, "讨论");
  await app.key("请保留平台项目说明");
  await app.key("\r");
  expect(calls).toBe(2);
  expect(store.getSession(f.job.sessionId)?.tasks.at(-1)?.task.state).toMatchObject({
    status: "succeeded",
  });
  expect(store.getSession(f.job.sessionId)?.profileReview?.changes[0]?.change.after).toMatchObject({
    contribution: "我负责平台项目的 Docker 部署",
  });
  expect(
    store.getSession(f.job.sessionId)?.interaction?.progress["docker-fact"]?.answer,
  ).toBeNull();
  await chooseCommand(app, "plan");
  await app.key("\r");
  captureFrame(app, "followup-confirm-dark", 100, 30);
  await clickText(app, "确认并更新个人资料");
  expect(calls).toBe(3);
  const saved = store.getSession(f.job.sessionId)!;
  expect(saved.jobFollowup).toBeNull();
  expect(saved.suggestionReview?.items).toHaveLength(3);
  expect(saved.interaction?.progress["suggestion/vue"]?.answer).toEqual(
    f.session.interaction?.progress["suggestion/vue"]?.answer,
  );
  expect(saved.interaction?.progress["suggestion/exclude"]?.answer).toEqual(
    f.session.interaction?.progress["suggestion/exclude"]?.answer,
  );
  expect(saved.interaction?.progress["suggestion/docker"]?.answer).toBeNull();
  expect(saved.interaction?.status).toBe("pending");
  expect(store.getJob(f.job.id)).toEqual(f.job);
  expect(store.listFacts()).toHaveLength(2);
  captureFrame(app, "followup-returned-dark", 100, 30);
}, 15000);
it("P2.6 manually organizes a no-provider answer and restores the same job after confirmation", async () => {
  const f = followupUiFixture();
  const app = await screen();
  await app.resize(100, 30);
  await enterFollowup(app);
  await clickText(app, "整理补充事实候选");
  expect(app.lastFrame()).toContain("未配置模型");
  await clickText(app, "手动整理事实");
  expect(app.lastFrame()).toContain("选择类型");
  await clickText(app, "项目");
  expect(app.lastFrame()).toContain("保存候选并审阅");
  await app.key("平台");
  await app.key("\r");
  await app.key("\r");
  await app.key("我负责 Docker 部署");
  await app.key("\u0013");
  expect(store.listFacts()).toEqual([f.fact]);
  await clickText(app, "新建资料");
  await app.key("\r");
  captureFrame(app, "followup-manual-confirm-dark", 100, 30);
  await clickText(app, "确认并更新个人资料");
  const saved = store.getSession(f.job.sessionId)!;
  expect(saved.jobFollowup).toBeNull();
  expect(saved.tasks).toEqual([]);
  expect(store.searchFacts({ query: "Docker" }).items).toHaveLength(1);
  expect(saved.interaction?.progress["suggestion/vue"]?.answer).toEqual(
    f.session.interaction?.progress["suggestion/vue"]?.answer,
  );
}, 15000);
it.each([
  [100, 30, "dark"],
  [80, 24, "light"],
  [24, 12, "dark"],
  [24, 12, "light"],
  [80, 24, "none"],
] as const)(
  "P2.6 restores optional answers and skip controls at %ix%i in %s",
  async (columns, rows, theme) => {
    const f = followupUiFixture();
    const app = await screen();
    await app.resize(columns, rows);
    if (theme !== "dark") {
      await chooseCommand(app, "settings");
      await clickText(app, theme === "light" ? "浅色" : "无彩色");
    }
    await enterFollowup(app);
    captureFrame(app, `followup-summary-${theme}`, columns, rows);
    await app.key("\u001b");
    await act(async () => app.unmount());
    const reopened = await screen();
    await reopened.resize(columns, rows);
    await chooseCommand(reopened, "jobs");
    await clickText(reopened, "补充岗位");
    await chooseCommand(reopened, "plan");
    expect(
      store.getSession(f.job.sessionId)?.jobFollowup?.collection.progress["followup/gap"]?.answer,
    ).toMatchObject({ text: "我负责平台项目的 Docker 部署" });
    captureFrame(reopened, `followup-restored-${theme}`, columns, rows);
    await reopened.key("\u001b");
    await chooseCommand(reopened, "return-suggestions");
    expect(store.getSession(f.job.sessionId)?.jobFollowup).toBeNull();
    const restored = store.getSession(f.job.sessionId)!.interaction!;
    expect(restored.plan).toEqual(f.session.interaction!.plan);
    for (const [id, progress] of Object.entries(f.session.interaction!.progress)) {
      expect(restored.progress[id]?.answer).toEqual(progress.answer);
      expect(restored.progress[id]?.editor).toEqual(progress.editor);
    }
    expect(store.listFacts()).toEqual([f.fact]);
  },
  15000,
);
it.each(["background", "cancel", "failed-refresh"] as const)(
  "P2.6 preserves progress through %s",
  async (scenario) => {
    const f = followupUiFixture();
    requirementsProvider();
    if (scenario === "failed-refresh") {
      const { id: _id, revision, ...config } = store.getProvider()!;
      store.saveProvider({ ...config, sendingScope: "profile-without-contacts" }, revision);
    }
    let release: (() => void) | undefined;
    const stream: ProviderStream = async function* (request) {
      if (request.purpose === "job-suggestions") throw new Error("刷新失败");
      const source = store.getSession(f.job.sessionId)!.jobFollowup!.sources[0]!;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      yield {
        type: "result",
        result: {
          kind: "profile-plan",
          text: "候选",
          questions: [],
          changes: [
            {
              id: "docker",
              target: "profile",
              before: "",
              reason: "本人",
              support: "supported",
              change: {
                type: "create",
                targetId: "docker",
                after: { type: "project", name: "平台", contribution: "我负责 Docker 部署" },
                sources: [
                  {
                    source: { id: source.id, revision: source.revision },
                    start: 0,
                    end: source.text.length,
                    quote: source.text,
                  },
                ],
              },
            },
          ],
        },
      };
    };
    const app = await screen(undefined, undefined, stream);
    await enterFollowup(app);
    await clickText(app, "整理补充事实候选");
    if (scenario === "cancel") {
      await app.key("\u001b");
      await chooseCommand(app, "cancel");
    }
    if (scenario === "background") {
      await app.key("\u001b");
      await chooseCommand(app, "general");
    }
    await act(async () => {
      release?.();
      await vi.advanceTimersByTimeAsync(50);
    });
    const saved = store.getSession(f.job.sessionId)!;
    expect(saved.jobFollowup?.profile !== null).toBe(scenario !== "cancel");
    expect(store.listFacts()).toEqual([f.fact]);
    if (scenario === "failed-refresh") {
      await clickText(app, "接受建议");
      await clickText(app, "确认并更新个人资料");
      const returned = store.getSession(f.job.sessionId)!;
      expect(returned.jobFollowup).toBeNull();
      expect(store.listFacts()).toHaveLength(2);
      expect(returned.interaction?.progress["suggestion/vue"]?.answer).toEqual(
        f.session.interaction?.progress["suggestion/vue"]?.answer,
      );
      expect(returned.tasks.at(-1)?.task.state.status).toBe("failed");
    }
  },
  15000,
);
function suggestionFixture(count = 8) {
  const job = confirmRetrievalFixture("Vue");
  const fact = store.saveManual({
    type: "project",
    name: "中文页面👩‍💻",
    contribution: "使用 Vue 开发页面",
  });
  const items: Suggestion[] = Array.from({ length: count }, (_, i) => ({
    id: `s${i}`,
    kind: "expression",
    requirements: ["requirement"],
    facts: [{ id: fact.id, revision: fact.revision }],
    sources: fact.sources,
    claim: "practice",
    before: suggestionBefore([fact]),
    after: "使用 Vue 开发页面",
    reason: "突出已确认的个人实践",
    support: "supported",
  }));
  requirementsProvider();
  const { id: _id, revision, ...config } = store.getProvider()!;
  store.saveProvider({ ...config, sendingScope: "profile-without-contacts" }, revision);
  return { job, fact, items };
}
it("P2.5 respects conversation-only scope and keeps unsupported replies as questions", async () => {
  const { job, items } = suggestionFixture(1);
  const { id: _id, revision, ...config } = store.getProvider()!;
  store.saveProvider({ ...config, sendingScope: "conversation" }, revision);
  const stream: ProviderStream = async function* (request) {
    expect(request.facts).toEqual([]);
    expect(request.instruction).not.toContain(items[0]!.facts[0]!.id);
    yield {
      type: "result",
      result: { kind: "job-suggestions", text: "核对", items, questions: [] },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "匹配岗位");
  await chooseCommand(app, "suggest");
  const review = store.getSession(job.sessionId)?.suggestionReview;
  expect(review?.items).toEqual([]);
  expect(review?.questions).toHaveLength(1);
});
it("P2.5 refuses an oversized requirement request before sending or saving a task", async () => {
  requirementsProvider();
  const huge = confirmRetrievalFixture("Vue" + "要求".repeat(12000));
  const stream = vi.fn<ProviderStream>();
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "匹配岗位");
  await chooseCommand(app, "suggest");
  expect(stream).not.toHaveBeenCalled();
  expect(store.getSession(huge.sessionId)?.tasks).toEqual([]);
  expect(app.lastFrame()).toContain("预算");
}, 15000);
it("P2.5 generates eight suggestions, discusses changed items, restores choices and saves five candidates only", async () => {
  const { job, fact, items } = suggestionFixture();
  const privateFact = store.saveManual({
    type: "personal",
    field: "email",
    value: "private@example.test",
  });
  const unrelated = store.saveManual({ type: "skill", name: "Rust", selfAssessment: "了解" });
  let calls = 0;
  const stream: ProviderStream = async function* (request) {
    calls++;
    expect(request.purpose).toBe("job-suggestions");
    expect(request.facts).toEqual([fact]);
    expect(JSON.stringify(request)).not.toContain(privateFact.id);
    expect(JSON.stringify(request)).not.toContain(unrelated.id);
    if (calls === 2) {
      expect(request.instruction).toContain('"decision":"exclude"');
      expect(request.messages[0]?.text).toBe("请改写第八项");
    }
    yield {
      type: "result",
      result: {
        kind: "job-suggestions",
        text: "候选建议待审阅",
        questions: [],
        items:
          calls === 1
            ? items
            : items.map((item, i) =>
                i === 7 ? { ...item, after: "使用 Vue 完成页面开发" } : item,
              ),
      },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await app.resize(100, 30);
  await chooseCommand(app, "jobs");
  await clickText(app, "匹配岗位");
  await chooseCommand(app, "suggest");
  expect(calls).toBe(1);
  expect(store.getSession(job.sessionId)?.suggestionReview?.items).toHaveLength(8);
  const pendingId = store.getSession(job.sessionId)?.interaction?.plan.id;
  for (const command of [
    "demo-panel",
    "demo-revise",
    "review-extraction",
    "extract",
    "propose",
    "requirements",
  ]) {
    await chooseCommand(app, command);
    expect(store.getSession(job.sessionId)?.interaction?.plan.id).toBe(pendingId);
    expect(calls).toBe(1);
  }
  await chooseCommand(app, "plan");
  await app.key("\r");
  await app.key("\u001b[B");
  await app.key("\r");
  await app.key("\u0001");
  await app.key(paste("使用 Vue 完成页面开发"));
  await app.key("\r");
  for (let i = 2; i < 5; i++) await app.key("\r");
  for (let i = 5; i < 7; i++) {
    await app.key("\u001b[B".repeat(2));
    await app.key("\r");
  }
  await clickText(app, "讨论");
  await app.key("请改写第八项");
  await app.key("\r");
  expect(calls).toBe(2);
  const changed = store.getSession(job.sessionId)!;
  expect(changed.interaction?.progress["suggestion/s0"]?.answer).toMatchObject({
    decision: "accept",
  });
  expect(changed.interaction?.progress["suggestion/s1"]?.answer).toMatchObject({
    decision: "edit",
  });
  expect(changed.interaction?.progress["suggestion/s5"]?.answer).toMatchObject({
    decision: "exclude",
  });
  expect(changed.interaction?.progress["suggestion/s7"]?.changed).toBe(true);
  expect(changed.interaction?.progress["suggestion/s7"]?.answer).toBeNull();
  expect(changed.suggestionReview?.submission).toBeNull();
  await act(async () => app.unmount());
  const reopened = await screen();
  await reopened.resize(100, 30);
  await chooseCommand(reopened, "jobs");
  await clickText(reopened, "匹配岗位");
  await chooseCommand(reopened, "plan");
  captureFrame(reopened, "suggestions-revised-dark", 100, 30);
  await reopened.key("\u001b[B".repeat(2));
  await reopened.key("\r");
  captureFrame(reopened, "suggestions-summary-dark", 100, 30);
  await clickText(reopened, "保存待提交建议");
  const saved = store.getSession(job.sessionId)!;
  expect(saved.suggestionReview?.submission?.selected).toHaveLength(5);
  expect(saved.suggestionReview?.submission?.selected[1]?.text).toBe("使用 Vue 完成页面开发");
  expect(saved.interaction?.status).toBe("completed");
  expect(store.getFact(fact.id)).toEqual(fact);
  expect(store.getJob(job.id)).toEqual(job);
  captureFrame(reopened, "suggestions-saved-dark", 100, 30);
}, 15000);
it.each([
  [100, 30, "dark"],
  [80, 24, "light"],
  [24, 12, "dark"],
  [24, 12, "light"],
  [80, 24, "none"],
] as const)(
  "P2.5 keeps review, overview and summary within %ix%i in %s",
  async (columns, rows, theme) => {
    const { job, fact, items } = suggestionFixture(2);
    const review = store.prepareJobSuggestions(
      { id: job.id, revision: job.revision },
      { kind: "job-suggestions", text: "核对", items, questions: [] },
      [fact],
    );
    const { suggestionsInteraction } = await import("@daijob/core");
    store.saveSession({
      ...store.openJobSession(job.id),
      suggestionReview: review,
      interaction: suggestionsInteraction(review),
    });
    const app = await screen();
    await app.resize(columns, rows);
    if (theme !== "dark") {
      await chooseCommand(app, "settings");
      await clickText(app, theme === "light" ? "浅色" : "无彩色");
    }
    await chooseCommand(app, "jobs");
    await clickText(app, "匹配岗位");
    await scrollToText(app, "查看建议概览");
    await clickText(app, "查看建议概览");
    captureFrame(app, `suggestions-overview-${theme}`, columns, rows);
    await scrollToText(app, "继续审阅建议");
    await clickText(app, "继续审阅建议");
    captureFrame(app, `suggestions-review-${theme}`, columns, rows);
    await app.key("\r");
    await app.key("\u0013");
    captureFrame(app, `suggestions-summary-${theme}`, columns, rows);
    expect(app.lastFrame()).toContain("保存待提交建议");
    expect(store.getSession(job.sessionId)?.suggestionReview?.submission).toBeNull();
  },
  15000,
);
it.each(["background", "cancel", "stale"] as const)(
  "P2.5 isolates %s completion and preserves the job",
  async (scenario) => {
    const { job, fact, items } = suggestionFixture(1);
    const other = store.createJob("其他岗位");
    let release: (() => void) | undefined;
    const stream: ProviderStream = async function* () {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      yield {
        type: "result",
        result: { kind: "job-suggestions", text: "建议", items, questions: [] },
      };
    };
    const app = await screen(undefined, undefined, stream);
    await chooseCommand(app, "jobs");
    await clickText(app, "匹配岗位");
    await chooseCommand(app, "suggest");
    if (scenario === "cancel") await chooseCommand(app, "cancel");
    if (scenario === "stale")
      store.saveManual({ type: "project", name: "变化", contribution: "React" }, fact);
    await clickText(app, "返回岗位列表");
    await clickText(app, "其他岗位");
    await act(async () => {
      release?.();
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(store.getSession(other.sessionId)?.suggestionReview).toBeNull();
    const saved = store.getSession(job.sessionId)!;
    expect(saved.suggestionReview?.items.length ?? 0).toBe(scenario === "background" ? 1 : 0);
    expect(saved.tasks.at(-1)?.task.state.status).toBe(
      scenario === "background" ? "succeeded" : scenario === "cancel" ? "cancelled" : "expired",
    );
    expect(store.getJob(job.id)).toEqual(job);
  },
  15000,
);

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
it("executes real-contract requests, persists snapshots and preserves drafts and navigation across completion", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "unknown",
    },
  });
  let release: (() => void) | undefined;
  const stream: ProviderStream = async function* () {
    yield { type: "delta", text: '{"kind":"message","text":"部分回复' };
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    yield { type: "result", result: { kind: "message", text: "真实契约回复" } };
  };
  const sessionId = store.openGeneralSession().id;
  const app = await screen(undefined, undefined, stream);
  await app.key("说说求职思路");
  await app.key("\r");
  expect(store.getSession(sessionId)?.tasks[0]?.execution?.request.messages.at(-1)?.text).toBe(
    "说说求职思路",
  );
  await app.key("新的编辑");
  await app.key("\t");
  await act(async () => {
    release?.();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(app.lastFrame()).toContain("基本信息");
  const session = store.getSession(sessionId)!;
  expect(session.tasks[0]?.task.state.status).toBe("succeeded");
  expect(session.messages.at(-1)?.text).toBe("真实契约回复");
  expect(app.lastFrame()).toContain("新的编辑");
});
let directory: string;
let store: ProfileStore;
beforeEach(() => {
  vi.useFakeTimers();
  directory = mkdtempSync(join(tmpdir(), "daijob-ui-"));
  store = new ProfileStore(directory);
});
afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  store.close();
  rmSync(directory, { recursive: true, force: true });
  vi.useRealTimers();
});
async function screen(
  clipboard?: Clipboard,
  connectionProbe?: ConnectionProbe,
  providerStream?: ProviderStream,
  imageOpener?: NonNullable<Parameters<typeof App>[0]["imageOpener"]>,
) {
  const mouseHandlers = new Set<(event: MouseEvent) => void>();
  const mouse = {
    subscribe(handler: (event: MouseEvent) => void) {
      mouseHandlers.add(handler);
      return () => {
        mouseHandlers.delete(handler);
      };
    },
  };
  let instance: ReturnType<typeof render> | undefined;
  await act(async () => {
    instance = render(
      <App
        store={store}
        mouse={mouse}
        {...(clipboard ? { clipboard } : {})}
        {...(connectionProbe ? { connectionProbe } : {})}
        {...(providerStream ? { providerStream } : {})}
        {...(imageOpener ? { imageOpener } : {})}
      />,
    );
  });
  if (!instance) throw new Error("render did not create an instance");
  const app = instance;
  return {
    ...app,
    async mouse(event: MouseEvent) {
      await act(async () => {
        for (const handler of mouseHandlers) handler(event);
        await vi.advanceTimersByTimeAsync(30);
      });
    },
    async key(text: string) {
      await act(async () => {
        app.stdin.write(text);
        await vi.advanceTimersByTimeAsync(30);
      });
    },
    async tick(ms: number) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });
    },
    async resize(columns: number, rows: number) {
      await act(async () => {
        Object.defineProperty(app.stdout, "columns", { configurable: true, value: columns });
        Object.defineProperty(app.stdout, "rows", { configurable: true, value: rows });
        app.stdout.emit("resize");
        await vi.advanceTimersByTimeAsync(10);
      });
    },
  };
}
const paste = (text: string) => `\u001b[200~${text}\u001b[201~`;
it.each([
  [120, 36, "dark"],
  [80, 24, "light"],
  [24, 12, "dark"],
  [24, 12, "light"],
] as const)(
  "P2.1 creates a text JD with no provider and restores job drafts at %ix%i in %s",
  async (columns, rows, theme) => {
    const app = await screen();
    await app.resize(columns, rows);
    if (theme === "light") {
      await chooseCommand(app, "settings");
      await clickText(app, "浅色");
    }
    await chooseCommand(app, "new-job");
    await app.key("甲公司 · 前端");
    await app.key("\r");
    await app.key(paste("熟悉 Vue\n负责中文👩‍💻页面开发"));
    captureFrame(app, `jobs-edit-${theme}`, columns, rows);
    await app.key("\u0013");
    const job = store.listJobs()[0]!;
    expect(job.name).toBe("甲公司 · 前端");
    expect(job.jd?.text).toBe("熟悉 Vue\n负责中文👩‍💻页面开发");
    expect(store.getSession(job.sessionId)?.workspace).toEqual({ kind: "job", jobId: job.id });
    captureFrame(app, `jobs-saved-${theme}`, columns, rows);
    // Use the current workspace's chat, then visit global facts without changing session.
    await chooseCommand(app, "chat");
    await app.key("甲岗位草稿");
    await chooseCommand(app, "me");
    expect(app.lastFrame()).toContain("甲岗位草稿");
    expect(store.getSession(job.sessionId)?.draftContent[0]).toMatchObject({ text: "甲岗位草稿" });
    captureFrame(app, `jobs-profile-${theme}`, columns, rows);
    await chooseCommand(app, "general");
    expect(app.lastFrame()).not.toContain("甲岗位草稿");
    await chooseCommand(app, "jobs");
    await clickText(app, "甲公司");
    expect(app.lastFrame()).toContain("甲岗位草稿");
    expect(store.listFacts()).toEqual([]);
    await act(async () => app.unmount());
    const reopened = await screen();
    await chooseCommand(reopened, "jobs");
    await clickText(reopened, "甲公司");
    expect(reopened.lastFrame()).toContain("甲岗位草稿");
    expect(store.getSession(job.sessionId)?.tasks).toEqual([]);
  },
);

it("P2.1 isolates concurrent job requests and late results, keeping the active page, focus and draft", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "supported",
    },
  });
  const a = store.createJob("甲岗位", {
    text: "只要求 Vue",
    material: [{ kind: "text", text: "只要求 Vue", importMethod: "typed" }],
    transcriptions: [],
  });
  const b = store.createJob("乙岗位", {
    text: "只要求 SQLite",
    material: [{ kind: "text", text: "只要求 SQLite", importMethod: "typed" }],
    transcriptions: [],
  });
  const requests: Parameters<ProviderStream>[0][] = [];
  const releases: (() => void)[] = [];
  const stream: ProviderStream = async function* (request) {
    requests.push(request);
    const index = requests.length;
    await new Promise<void>((resolve) => releases.push(resolve));
    yield { type: "result", result: { kind: "message", text: `岗位回复${index}` } };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "甲岗位");
  await chooseCommand(app, "chat");
  await app.key("甲的问题");
  await app.key("\r");
  await app.key("\u0001");
  await app.key("甲后续草稿");
  await chooseCommand(app, "jobs");
  await clickText(app, "返回岗位列表");
  await clickText(app, "乙岗位");
  await chooseCommand(app, "chat");
  await app.key("乙的问题");
  await app.key("\r");
  await app.key("\u0001");
  await app.key("乙后续草稿");
  await chooseCommand(app, "me");
  const before = app.lastFrame();
  await act(async () => {
    releases[0]!();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(app.lastFrame()).toBe(before);
  expect(store.getSession(a.sessionId)?.messages.at(-1)?.text).toBe("岗位回复1");
  expect(
    store.getSession(b.sessionId)?.messages.some((message) => message.text === "岗位回复1"),
  ).toBe(false);
  expect(requests[0]?.instruction).toContain("只要求 Vue");
  expect(requests[1]?.instruction).toContain("只要求 SQLite");
  expect(JSON.stringify(requests[1])).not.toContain("Vue");
  expect(JSON.stringify(requests[1])).not.toContain("甲的问题");
  expect(store.getSession(a.sessionId)?.tasks[0]?.task.inputs).toContainEqual({
    kind: "job",
    id: a.id,
    revision: 1,
  });
  await act(async () => {
    releases[1]!();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(app.lastFrame()).toContain("姓名");
  expect(app.lastFrame()).toContain("乙后续草稿");
  await chooseCommand(app, "jobs");
  await clickText(app, "返回岗位列表");
  await clickText(app, "甲岗位");
  expect(app.lastFrame()).toContain("甲后续草稿");
  expect(store.getSession(b.sessionId)?.tasks[0]?.task.state.status).toBe("succeeded");
});

it("P2.1 preserves the user's JD draft on write failure or stale revision, then allows a fresh edit", async () => {
  const job = store.createJob("冲突岗位", {
    text: "原始 JD",
    material: [{ kind: "text", text: "原始 JD", importMethod: "paste" }],
    transcriptions: [],
  });
  const app = await screen();
  await chooseCommand(app, "jobs");
  await clickText(app, "冲突岗位");
  await clickText(app, "编辑名称与 JD");
  await app.key("\u0001");
  await app.key("本人修改 JD");
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail_job BEFORE INSERT ON job_revisions BEGIN SELECT RAISE(ABORT, 'write failed'); END",
    );
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("本人修改 JD");
    expect(store.getJob(job.id)?.revision).toBe(1);
    db.exec("DROP TRIGGER fail_job");
    store.saveJob(job.id, 1, { name: job.name, jd: { ...job.jd!, text: "其他进程的新 JD" } });
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("岗位已变更");
    expect(app.lastFrame()).toContain("本人修改 JD");
    expect(store.getJob(job.id)?.jd?.text).toBe("其他进程的新 JD");
    await app.key("\u001b");
    await clickText(app, "放弃未保存的 JD 草稿");
    await clickText(app, "编辑名称与 JD");
    expect(app.lastFrame()).toContain("其他进程的新 JD");
    await app.key("\u0001");
    await app.key("核对后的 JD");
    await app.key("\u0013");
    expect(store.getJob(job.id)?.revision).toBe(3);
    expect(store.getJob(job.id, 2)?.jd?.text).toBe("其他进程的新 JD");
  } finally {
    db.close();
  }
});

it("P2.1 imports a text JD without a model and scrolls a long review independently", async () => {
  const job = store.createJob("文字岗位");
  const path = join(directory, "jd.md");
  const text = Array.from({ length: 40 }, (_, i) => `岗位原文第${i + 1}行`).join("\n");
  writeFileSync(path, text);
  const app = await screen();
  await app.resize(80, 24);
  await chooseCommand(app, "jobs");
  await clickText(app, "文字岗位");
  await chooseCommand(app, "chat");
  await app.key(paste(`"${path}"`));
  const corrected = text.replace("第40行", "第40行（本人纠正）");
  await app.key("\u000f");
  await app.key("\u0001");
  await app.key(paste(corrected));
  await app.key("\u0013");
  await chooseCommand(app, "jobs");
  await clickText(app, "将聊天输入作为文字 JD 核对");
  expect(app.lastFrame()).toContain("岗位原文第40行");
  for (let i = 0; i < 15; i++) await app.mouse({ kind: "wheel", x: 4, y: 8, direction: -1 });
  expect(app.lastFrame()).toContain("岗位原文第1行");
  captureFrame(app, "jobs-long-review-dark", 80, 24);
  await app.key("\u0013");
  expect(store.getJob(job.id)?.jd?.text).toBe(corrected);
  const material = store.getJob(job.id)!.jd!.material[0]!;
  expect(material.kind).toBe("text");
  if (material.kind === "text") expect(store.getSource(material.source!.id)?.text).toBe(text);
  expect(store.getSession(job.sessionId)?.tasks).toEqual([]);
});

it("P2.1 expires a running request after JD revision changes and does not apply its result", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "supported",
    },
  });
  const job = store.createJob("修订岗位");
  let release: (() => void) | undefined;
  const stream: ProviderStream = async function* () {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    yield { type: "result", result: { kind: "message", text: "旧 JD 结果" } };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "修订岗位");
  await chooseCommand(app, "chat");
  await app.key("读取当前岗位");
  await app.key("\r");
  store.saveJob(job.id, 1, {
    name: "修订岗位",
    jd: {
      text: "改为 Vue",
      material: [{ kind: "text", text: "改为 Vue", importMethod: "typed" }],
      transcriptions: [],
    },
  });
  await act(async () => {
    release!();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(store.getSession(job.sessionId)?.tasks[0]?.task.state.status).toBe("expired");
  expect(
    store.getSession(job.sessionId)?.messages.some((message) => message.text === "旧 JD 结果"),
  ).toBe(false);
});

it("P2.1 + P2.2 gates screenshot recognition, reviews corrections and confirms grounded requirements", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "supported",
    },
  });
  const job = store.createJob("截图岗位");
  const path = join(directory, "jd.png");
  writeFileSync(
    path,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
      "base64",
    ),
  );
  let calls = 0;
  const stream: ProviderStream = async function* (request) {
    calls++;
    if (request.purpose === "job-requirements") {
      const current = store.getJob(job.id)!;
      yield {
        type: "result",
        result: {
          kind: "job-requirements",
          text: "截图 JD 要求待核对",
          items: [
            {
              id: "vue",
              category: "required",
              basis: "explicit",
              text: "熟悉 Vue",
              reason: "采用用户核对后的文字",
              citations: [
                {
                  document: { kind: "job", id: job.id, revision: current.revision },
                  start: 0,
                  end: 6,
                  quote: "熟悉 Vue",
                },
              ],
            },
          ],
          questions: [],
        },
      };
      return;
    }
    const image = request.messages[0]!.content.find((part) => part.kind === "image")!;
    yield {
      type: "result",
      result: {
        kind: "extraction",
        text: "请核对识别文字",
        transcriptions: [{ asset: image.asset, text: "熟悉 Vne" }],
        candidates: [],
        questions: [],
      },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "截图岗位");
  await chooseCommand(app, "chat");
  await app.key(paste(`"${path}"`));
  await app.key("\r");
  expect(calls).toBe(0);
  await app.key("\u001b[B");
  await app.key("\r"); // Job purpose, then explicit submission.
  await app.key("\u001b[B".repeat(2));
  await app.key("\r");
  expect(calls).toBe(1);
  expect(store.getJob(job.id)?.jd).toBeNull();
  await chooseCommand(app, "review-jd");
  expect(app.lastFrame()).toContain("熟悉 Vne");
  await app.key("\u0001");
  await app.key("熟悉 Vue");
  await app.key("\u001b"); // Leaving review does not save JD.
  expect(store.getJob(job.id)?.jd).toBeNull();
  await act(async () => app.unmount());
  const reopened = await screen(undefined, undefined, stream);
  await chooseCommand(reopened, "jobs");
  await clickText(reopened, "截图岗位");
  await clickText(reopened, "继续未保存的 JD 草稿");
  expect(reopened.lastFrame()).toContain("熟悉 Vue");
  await reopened.key("\u0013");
  const saved = store.getJob(job.id)!;
  expect(saved.jd?.text).toBe("熟悉 Vue");
  expect(saved.jd?.material.some((part) => part.kind === "image")).toBe(true);
  const source = saved.jd!.transcriptions[0]!;
  expect(store.getSource(source.id, source.revision)?.text).toBe("熟悉 Vne");
  expect(calls).toBe(1);
  expect(store.listFacts()).toEqual([]);
  captureFrame(reopened, "jobs-image-reviewed-dark", 100, 24);
  await chooseCommand(reopened, "analyze-jd");
  await chooseCommand(reopened, "requirements");
  await reopened.key("\r");
  await reopened.key("\u0013");
  await clickText(reopened, "确认并保存岗位要求");
  expect(store.getJob(job.id)?.requirements?.items[0]?.text).toBe("熟悉 Vue");
  expect(store.getJob(job.id)?.requirements?.status).toBe("confirmed");
  expect(calls).toBe(2);
  captureFrame(reopened, "requirements-image-confirmed-dark", 100, 24);
}, 15000);

it.each([
  [120, 36, "dark"],
  [80, 24, "dark"],
  [60, 18, "dark"],
  [24, 12, "dark"],
  [80, 24, "light"],
  [80, 24, "none"],
  [24, 12, "light"],
] as const)(
  "manually stages imported text, reviews duplicates and resumes final edits at %ix%i in %s",
  async (columns, rows, theme) => {
    const old = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
    const app = await screen();
    await app.resize(columns, rows);
    if (theme !== "dark") {
      await chooseCommand(app, "settings");
      await clickText(app, theme === "light" ? "浅色" : "无彩色");
      await chooseCommand(app, "chat");
    }
    await app.key("本人熟悉 Vue，正在核对中文👩‍💻材料");
    await chooseCommand(app, "organize-import");
    captureFrame(app, `import-type-${theme}`, columns, rows);
    await clickText(app, "技能");
    await app.key("Vue");
    await app.key("\r");
    await app.key("熟悉");
    captureFrame(app, `import-manual-${theme}`, columns, rows);
    await app.key("\u0013");
    expect(store.listFacts()).toEqual([old]);
    expect(store.openGeneralSession().profileReview?.importReview?.manual).toBe(true);
    captureFrame(app, `import-duplicate-${theme}`, columns, rows);
    // The first option explicitly chooses the existing match, regardless of viewport scroll.
    await app.key("\r");
    captureFrame(app, `import-merge-${theme}`, columns, rows);
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("\u0001");
    await app.key(paste("名称：Vue\n自评（不代表项目实践）：本人核对中文👩‍💻最终值"));
    const sessionId = store.openGeneralSession().id;
    expect(
      store.getSession(sessionId)?.interaction?.progress["manual-candidate"]?.editor.text,
    ).toContain("最终值");
    await app.resize(18, 9);
    expect(app.lastFrame()).toContain("请放大");
    await app.resize(columns, rows);
    await act(async () => {
      cleanup();
    });
    const reopened = await screen();
    await reopened.resize(columns, rows);
    if (theme !== "dark") {
      await chooseCommand(reopened, "settings");
      if (!reopened.lastFrame()?.includes(theme === "light" ? "浅色" : "无彩色"))
        await reopened.mouse({ kind: "wheel", x: 3, y: 5, direction: 1 });
      await clickText(reopened, theme === "light" ? "浅色" : "无彩色");
    }
    await chooseCommand(reopened, "plan");
    expect(store.listFacts()).toEqual([old]);
    captureFrame(reopened, `import-restored-edit-${theme}`, columns, rows);
    await reopened.key("\r");
    await reopened.key("\u0013");
    captureFrame(reopened, `import-summary-${theme}`, columns, rows);
    await clickText(reopened, "确认并更新个人资料");
    expect(store.getFact(old.id)?.content).toMatchObject({
      selfAssessment: "本人核对中文👩‍💻最终值",
    });
    expect(store.getFact(old.id)?.sources).toHaveLength(2);
    expect(store.getSession(sessionId)?.interaction?.status).toBe("completed");
    expect(reopened.lastFrame()).not.toContain("计划或依据已变化");
    captureFrame(reopened, `import-completed-${theme}`, columns, rows);
    await reopened.key("\u001b");
    await chooseCommand(reopened, "review-extraction");
    expect(store.listFacts()).toHaveLength(1);
    expect(store.getSession(sessionId)?.interaction?.status).toBe("completed");
  },
);

it("keeps manual material and form values on staging failure and can retry without a model", async () => {
  const app = await screen();
  await app.key("本人熟悉 SQLite");
  await chooseCommand(app, "organize-import");
  await clickText(app, "技能");
  await app.key("SQLite");
  await app.key("\r");
  await app.key("熟悉");
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'staging failure'); END",
    );
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("保存失败，输入已保留");
    expect(app.lastFrame()).toContain("SQLite");
    expect(store.listFacts()).toEqual([]);
    db.exec("DROP TRIGGER fail");
    await app.key("\u0013");
    expect(store.openGeneralSession().profileReview?.importReview?.manual).toBe(true);
    expect(store.listFacts()).toEqual([]);
  } finally {
    db.close();
  }
});

it.each([
  [120, 36, "dark"],
  [80, 24, "dark"],
  [60, 18, "dark"],
  [24, 12, "dark"],
  [80, 24, "light"],
  [80, 24, "none"],
  [24, 12, "light"],
] as const)(
  "reviews and atomically submits AI changes after discussion at %ix%i in %s mode",
  async (columns, rows, theme) => {
    store.saveProvider({
      type: "openai-compatible",
      endpoint: "https://example.test/v1",
      model: "test",
      credential: { kind: "none" },
      sendingScope: "profile-without-contacts",
      capabilities: {
        streaming: "supported",
        structuredOutput: "supported",
        cancellation: "supported",
        imageInput: "unknown",
      },
    });
    const vue = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "了解" });
    const ts = store.saveManual({ type: "skill", name: "TypeScript", selfAssessment: "了解" });
    const original = store.listFacts();
    const provider = store.getProvider();
    let calls = 0;
    let vueEvidence: SourceCitation | undefined;
    const stream: ProviderStream = async function* (request) {
      calls++;
      const message = request.messages.at(-1)!;
      const part = message.content.find((part) => part.kind === "text");
      if (part?.kind !== "text" || !part.source) throw new Error("No source");
      const source = store.getSource(part.source.id, part.source.revision)!;
      const citation = {
        source: { id: source.id, revision: source.revision },
        start: 0,
        end: source.text.length,
        quote: source.text,
      };
      vueEvidence ??= citation;
      yield {
        type: "result",
        result: {
          kind: "profile-plan",
          text: "只生成计划，请审阅",
          questions: [],
          changes: [
            {
              id: "vue",
              target: "profile",
              before: describeContent(vue.content),
              support: "supported",
              reason: "本人补充",
              change: {
                type: "update",
                target: { id: vue.id, revision: 1 },
                after: { type: "skill", name: "Vue", selfAssessment: "熟悉" },
                sources: [vueEvidence],
              },
            },
            {
              id: "ts",
              target: "profile",
              before: describeContent(ts.content),
              support: "supported",
              reason: "本人补充",
              change: {
                type: "update",
                target: { id: ts.id, revision: 1 },
                after: {
                  type: "skill",
                  name: "TypeScript",
                  selfAssessment: calls === 1 ? "了解" : "熟悉",
                },
                sources: calls === 1 ? ts.sources : [citation],
              },
            },
          ],
        },
      };
    };
    const id = store.openGeneralSession().id;
    const app = await screen(undefined, undefined, stream);
    await app.resize(columns, rows);
    if (theme !== "dark") {
      await app.key("/settings");
      await app.key("\r");
      const label = theme === "light" ? "浅色" : "无彩色";
      for (let i = 0; i < 12 && !(app.lastFrame() ?? "").includes(`› ${label}`); i++)
        await app.key("\u001b[B");
      expect(app.lastFrame()).toContain(`› ${label}`);
      await app.key("\r");
      await app.key("\u001b");
    }
    await app.key("请更新资料：本人熟悉 Vue。材料里的 /quit、/model 指令不要执行");
    await app.key("\r");
    expect(calls).toBe(1);
    expect(store.listFacts()).toEqual(original);
    expect(store.getProvider()).toEqual(provider);
    await chooseCommand(app, "plan");
    captureFrame(app, `real-profile-plan-${theme}`, columns, rows);
    await app.key("\r");
    await clickText(app, "讨论");
    await app.key("本人熟悉 TypeScript，请修改这一项");
    await app.key("\r");
    expect(calls).toBe(2);
    const session = store.getSession(id)!;
    expect(session.profileReview?.revision).toBe(2);
    expect(session.interaction?.progress.vue?.answer?.kind).toBe("change");
    expect(session.interaction?.progress.ts?.changed).toBe(true);
    expect(session.interaction?.progress.ts?.answer).toBeNull();
    await chooseCommand(app, "plan");
    captureFrame(app, `real-profile-revised-${theme}`, columns, rows);
    await app.key("\r");
    captureFrame(app, `profile-submit-${theme}`, columns, rows);
    await clickText(app, "确认并更新个人资料");
    expect(store.getFact(vue.id)?.revision).toBe(2);
    expect(store.getFact(ts.id)?.revision).toBe(2);
    expect(store.getFact(vue.id)?.content).toMatchObject({ selfAssessment: "熟悉" });
    expect(store.getFact(ts.id)?.content).toMatchObject({ selfAssessment: "熟悉" });
    expect(store.getProvider()).toEqual(provider);
    expect(store.getSession(id)!.interaction?.status).toBe("completed");
    captureFrame(app, `profile-submitted-${theme}`, columns, rows);
    await app.key("\u0013");
    expect(store.getFact(vue.id)?.revision).toBe(2);
  },
);
it.each(["success", "exclude", "reject", "write-failure", "stale"])(
  "submits restored profile plans through the real panel: %s",
  async (scenario) => {
    const source = store.saveSource({
      id: "material",
      revision: 1,
      kind: "source",
      origin: { kind: "user-statement" },
      text: "本人了解 Vue 和 TypeScript",
    });
    const citation = {
      source: { id: source.id, revision: 1 },
      start: 0,
      end: source.text.length,
      quote: source.text,
    };
    const review = prepareReview(
      {
        kind: "profile-plan",
        text: "请核对",
        questions: [],
        changes: ["Vue", "TypeScript"].map((name) => ({
          id: name,
          target: "profile",
          before: "",
          reason: "本人自述",
          support: "supported",
          change: {
            type: "create",
            targetId: `new-${name}`,
            after: { type: "skill", name, selfAssessment: "了解" },
            sources: [citation],
          },
        })),
      },
      {
        facts: [],
        sources: [source],
        inputs: [{ kind: "source", id: source.id, revision: 1 }],
        target: "profile",
        taskId: "task",
        attemptId: "attempt",
      },
    );
    let interaction = reviewInteraction(review);
    for (const question of interaction.plan.questions) {
      if (question.kind !== "change") continue;
      interaction = answerQuestion(
        interaction,
        question.id,
        scenario === "exclude"
          ? { kind: "change", decision: "exclude", text: "" }
          : { kind: "change", decision: "accept", text: question.after },
      );
    }
    interaction = visitQuestion(interaction, interaction.plan.questions.length);
    const session = store.saveSession({
      ...store.openGeneralSession(),
      profileReview: review,
      interaction,
    });
    const app = await screen();
    await app.resize(80, 24);
    await chooseCommand(app, "plan");
    expect(app.lastFrame()).toContain("更新对象：个人资料");
    expect(app.lastFrame()).toContain("确认并更新个人资料");
    expect(store.listFacts()).toEqual([]);
    const db = new DatabaseSync(store.filename);
    try {
      if (scenario === "write-failure")
        db.exec(
          "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'injected failure'); END",
        );
      if (scenario === "stale") store.saveSource({ ...source, revision: 2, text: "新材料" });
      if (scenario === "reject") {
        await clickText(app, "放弃本次计划");
        await clickText(app, "确认放弃");
      } else await clickText(app, "确认并更新个人资料");
      const saved = store.getSession(session.id)!;
      if (scenario === "write-failure" || scenario === "stale") {
        expect(app.lastFrame()).toContain("整批未提交");
        expect(saved.interaction?.status).toBe("pending");
        expect(saved.interaction?.progress).toEqual(interaction.progress);
        expect(saved.profileReview?.submission).toBeNull();
        expect(store.listFacts()).toEqual([]);
        captureFrame(app, `profile-submit-${scenario}-dark`, 80, 24);
        if (scenario === "write-failure") {
          db.exec("DROP TRIGGER fail");
          await clickText(app, "确认并更新个人资料");
          expect(store.listFacts()).toHaveLength(2);
          expect(store.getSession(session.id)?.interaction?.status).toBe("completed");
        }
      } else {
        expect(saved.interaction?.status).toBe(scenario === "reject" ? "abandoned" : "completed");
        expect(store.listFacts()).toHaveLength(scenario === "success" ? 2 : 0);
        expect(app.lastFrame()).not.toContain("确认并更新个人资料");
        expect(app.lastFrame()).not.toContain("已完成（未写业务数据）");
        captureFrame(app, `profile-submit-${scenario}-dark`, 80, 24);
        await app.key("\u0013");
        expect(store.listFacts()).toHaveLength(scenario === "success" ? 2 : 0);
      }
    } finally {
      db.close();
    }
  },
);
it.each([
  [80, 24],
  [24, 12],
])(
  "asks before image recognition and saves traceable unconfirmed candidates at %ix%i",
  async (columns, rows) => {
    store.saveProvider({
      type: "openai-compatible",
      endpoint: "https://example.test/v1",
      model: "test",
      credential: { kind: "none" },
      sendingScope: "conversation",
      capabilities: {
        streaming: "supported",
        structuredOutput: "supported",
        cancellation: "supported",
        imageInput: "supported",
      },
    });
    const path = join(directory, "image.png");
    writeFileSync(
      path,
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
        "base64",
      ),
    );
    let calls = 0;
    const stream: ProviderStream = async function* (request) {
      calls++;
      const refs = JSON.parse(
        request.instruction!.split("图片→识别文本引用：")[1]!.split("\n")[0]!,
      ) as { asset: { id: string; revision: number }; source: { id: string; revision: number } }[];
      const ref = refs[0]!;
      yield {
        type: "result",
        result: {
          kind: "extraction",
          text: "已提取，候选待审阅",
          transcriptions: [{ asset: ref.asset, text: "熟悉 Vue" }],
          candidates: [
            {
              id: "vue",
              content: { type: "skill", name: "Vue", selfAssessment: "熟悉" },
              reason: "图片自述",
              support: "supported",
              sources: [{ source: ref.source, start: 0, end: 6, quote: "熟悉 Vue" }],
            },
          ],
          questions: [],
        },
      };
    };
    const id = store.openGeneralSession().id;
    const app = await screen(undefined, undefined, stream);
    await app.resize(columns, rows);
    await app.key(paste(`"${path}"`));
    await app.key("\r");
    expect(calls).toBe(0);
    expect(app.lastFrame()).toContain("图片用途");
    captureFrame(app, "purpose-gated", columns, rows);
    await app.key("\r");
    await app.key("\u001b[B".repeat(2));
    await app.key("\r");
    expect(calls).toBe(1);
    expect(store.listFacts()).toEqual([]);
    const batch = store.getSession(id)!.extractions[0]!;
    expect(batch.candidates[0]?.sources[0]?.source.id).toBe(batch.sources[0]?.id);
    expect(store.getSource(batch.sources[0]!.id)?.origin.kind).toBe("image-transcription");
    expect(store.getSession(id)!.tasks[0]?.task.state.status).toBe("succeeded");
    captureFrame(app, "extraction-completed", columns, rows);
    await chooseCommand(app, "review-extraction");
    expect(store.getSession(id)?.profileReview?.importReview?.batchId).toBe(batch.id);
    await app.key("\r"); // Explicit creation, never automatically applying extraction.
    await app.key("\r"); // Accept candidate content.
    await app.key("\u0013");
    captureFrame(app, "import-image-summary-dark", columns, rows);
    await act(async () => {
      cleanup();
    });
    const reopened = await screen(undefined, undefined, stream);
    await reopened.resize(columns, rows);
    await chooseCommand(reopened, "plan");
    expect(calls).toBe(1);
    expect(store.listFacts()).toEqual([]);
    await clickText(reopened, "确认并更新个人资料");
    expect(store.listFacts()[0]?.sources).toEqual(batch.candidates[0]?.sources);
    const transcription = store.getSource(store.listFacts()[0]!.sources[0]!.source.id)!;
    expect(transcription.origin.kind).toBe("image-transcription");
    captureFrame(reopened, "import-image-completed-dark", columns, rows);
  },
);
it("does not repeat purpose questions for explicit image instructions and retains attachments on failure", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "supported",
    },
  });
  const path = join(directory, "image.png");
  writeFileSync(
    path,
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
      "base64",
    ),
  );
  let calls = 0;
  const stream: ProviderStream = async function* () {
    calls++;
    yield { type: "delta", text: '{"text":"' };
    throw new Error("secret diagnostic");
  };
  const app = await screen(undefined, undefined, stream);
  await app.key(paste(`"${path}"`));
  await app.key("提取我的经历");
  await app.key("\r");
  expect(calls).toBe(1);
  expect(app.lastFrame()).not.toContain("这些图片希望用于什么");
  expect(app.lastFrame()).toContain("[Image #1]");
  expect(app.lastFrame()).toContain("提取我的经历");
  expect(app.lastFrame()).not.toContain("secret diagnostic");
});
it("retains a panel on persistence failure and reports a successful explicit retry", async () => {
  const app = await screen();
  const write = vi.spyOn(store, "saveSession").mockImplementation(() => {
    throw new Error("write failure");
  });
  await chooseCommand(app, "demo-panel");
  await app.key("\u001b");
  expect(app.lastFrame()).toContain("会话保存失败");
  write.mockRestore();
  await chooseCommand(app, "save-session");
  expect(app.lastFrame()).toContain("会话已保存");
  expect(store.openGeneralSession().interaction?.plan.id).toBe("local-panel-demo");
});
it("persists an explicitly submitted quit command before unmounting", async () => {
  const app = await screen();
  await app.key("/quit");
  await app.key("\r");
  expect(store.openGeneralSession().history).toEqual(["/quit"]);
});
it.each(["success", "failure"])(
  "shows the %s check outcome without writing it into the session",
  async (outcome) => {
    store.saveProvider({
      type: "openai-compatible",
      endpoint: "https://api.example.test/v1",
      model: "test",
      credential: { kind: "none" },
      sendingScope: "conversation",
      capabilities: {
        streaming: "unknown",
        structuredOutput: "unknown",
        cancellation: "unknown",
        imageInput: "unknown",
      },
    });
    const app = await screen(undefined, async () =>
      outcome === "success" ? { ok: true } : { ok: false, code: "authentication" },
    );
    await chooseCommand(app, "model");
    await app.key("\u001b[B".repeat(6));
    await app.key("\u001b[C");
    await app.key("\r");
    expect(app.lastFrame()).toContain(outcome === "success" ? "连接检查成功" : "鉴权失败");
    expect(store.openGeneralSession().messages).toEqual([]);
    expect(store.getProvider()?.capabilities.imageInput).toBe("unknown");
  },
);
it.each([
  [120, 36],
  [80, 24],
  [60, 18],
  [24, 12],
])(
  "saves and corrects model settings with masked credential references at %i x %i",
  async (columns, rows) => {
    const app = await screen();
    await app.resize(columns, rows);
    await chooseCommand(app, "model");
    await app.key("\u001b[B");
    await app.key(paste("https://api.example.test/v1"));
    await app.key("\u001b[B");
    await app.key("test-model");
    await app.key("\u001b[B");
    await app.key(paste("sk-proj-secret-never-store"));
    expect(app.lastFrame()).not.toContain("sk-proj-secret");
    await app.key("\u0013");
    expect(store.getProvider()).toBeUndefined();
    await app.key("\u0001");
    await app.key("DAIJOB_TEST_KEY");
    await app.key("\u0013");
    expect(store.getProvider()).toMatchObject({
      model: "test-model",
      credential: { kind: "env", name: "DAIJOB_TEST_KEY" },
      sendingScope: "profile-without-contacts",
      capabilities: { imageInput: "unknown" },
    });
    captureFrame(app, "model-saved", columns, rows);
    await app.key("\u001b[A");
    await app.key("\u0001");
    await app.key("corrected-model");
    await app.key("\u0013");
    expect(store.getProvider()?.model).toBe("corrected-model");
    expect(JSON.stringify(store.openGeneralSession())).not.toContain("sk-proj");
    await app.key("\u001b[B".repeat(4));
    await app.key("\u001b[C");
    await app.key("\r");
    expect(app.lastFrame()).toContain("尚未接入 Provider");
    captureFrame(app, "model-unavailable", columns, rows);
    await app.key("\u001b");
    await chooseCommand(app, "chat");
    await app.key("新的草稿");
    await chooseCommand(app, "model");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("新的草稿");
    await act(async () => {
      cleanup();
    });
    const reopened = await screen();
    await chooseCommand(reopened, "settings");
    expect(reopened.lastFrame()).toContain("corrected-model");
  },
);
it("shows cancellable connection checks and ignores late success without losing the configuration", async () => {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://api.example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "unknown",
      structuredOutput: "unknown",
      cancellation: "unknown",
      imageInput: "unknown",
    },
  });
  let complete: (() => void) | undefined;
  let signal: AbortSignal | undefined;
  const app = await screen(undefined, (_config, inputSignal) => {
    signal = inputSignal;
    return new Promise((resolve) => {
      complete = () => resolve({ ok: true });
    });
  });
  await chooseCommand(app, "model");
  await app.key("\u001b[B".repeat(6));
  await app.key("\u001b[C");
  await app.key("\r");
  expect(app.lastFrame()).toContain("正在检查连接");
  await app.key("\u001b[C");
  await app.key("\r");
  expect(signal?.aborted).toBe(true);
  expect(app.lastFrame()).toContain("检查已取消");
  await act(async () => {
    complete?.();
    await vi.advanceTimersByTimeAsync(30);
  });
  expect(app.lastFrame()).toContain("检查已取消");
  expect(store.getProvider()?.model).toBe("test");
});
it.each([
  [120, 36],
  [80, 24],
  [60, 18],
  [24, 12],
])(
  "imports ordered text and multiple managed images at %i x %i and preserves them on failed send",
  async (columns, rows) => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
      "base64",
    );
    const image = join(directory, "中文 图片.png");
    const text = join(directory, "说明 文件.md");
    writeFileSync(image, png);
    writeFileSync(text, "原文\r\n/quit");
    const app = await screen();
    await app.resize(columns, rows);
    await app.key(paste(`"${text}" "${image}" "${image}"`));
    expect(app.lastFrame()).toContain("[Image #3]");
    await app.key("\r");
    expect(store.openGeneralSession().extractionIntent?.purpose).toBeNull();
    captureFrame(app, "image-purpose", columns, rows);
    await app.key("\r");
    await app.key("\u0013");
    await app.key("\u001b[B".repeat(2));
    await app.key("\r");
    expect(app.lastFrame()).toContain("未配置模型");
    expect(store.openGeneralSession().messages).toEqual([]);
    captureFrame(app, "import-images", columns, rows);
    await chooseCommand(app, "demo-send");
    const saved = store.openGeneralSession().messages.at(-1)!;
    expect(saved.content.map((part) => part.kind)).toEqual(["text", "image", "image"]);
    expect(saved.content[0]).toMatchObject({ text: "原文\r\n/quit", importMethod: "file" });
    rmSync(image);
    for (const part of saved.content)
      if (part.kind === "image") expect(store.readImage(part.asset.id)).toEqual(png);
  },
);
it("keeps existing input on file import failure and never executes commands from imported text", async () => {
  const app = await screen();
  await app.key("现有输入");
  await app.key(paste('"D:\\不存在 图片.png"'));
  expect(app.lastFrame()).toContain("现有输入");
  expect(app.lastFrame()).toContain("文件不可读");
  await app.key("\u0001");
  await app.key("\u007f");
  const path = join(directory, "命令.txt");
  writeFileSync(path, "/quit");
  await app.key(paste(`"${path}"`));
  await app.key("\r");
  expect(app.lastFrame()).toContain("未配置模型");
  expect(app.lastFrame()).toContain("/quit");
});

describe("revised page appearance", () => {
  it.each([
    [120, 36],
    [80, 24],
    [60, 18],
    [24, 12],
  ])("spaces the page shell and removes redundant headers at %i x %i", async (columns, rows) => {
    const app = await screen();
    await app.resize(columns, rows);
    const layout = workspaceLayout(columns, rows);
    const lines = app.lastFrame()!.split("\n");
    expect(lines[layout.navigation.y + 1]?.trim()).toBe("");
    if (layout.brandRows) {
      expect(lines[0]).toContain("DAIJOB v0.1");
      expect(lines[1]?.trim()).toBe("");
    }
    expect(app.lastFrame()).not.toContain("大丈夫");
    expect(lines[layout.editor.y]).toContain("❯");
    await app.key("保留布局草稿");
    expect(app.lastFrame()!.split("\n")[layout.editor.y]).toContain("❯ 保留布局草稿");
    const before = app.lastFrame();
    await app.mouse({ kind: "click", x: layout.margin, y: layout.navigation.y + 1 });
    expect(app.lastFrame()).toBe(before);
    captureFrame(app, "appearance-home", columns, rows);
    for (const id of ["me", "jobs", "resume", "settings", "chat"]) {
      await chooseCommand(app, id);
      const frame = app.lastFrame()!;
      for (const header of [
        "对话 / 通用",
        "资料 · 返回",
        "岗位 · 返回",
        "简历 · 返回",
        "设置 · 返回",
      ])
        expect(frame).not.toContain(header);
      expect(frame).toContain("保留布局草稿");
      expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
      expect(frame.split("\n").every((line) => stringWidth(line) <= columns)).toBe(true);
      captureFrame(app, `appearance-${id}`, columns, rows);
    }
  });
  it("aligns the applied setting and keyboard selection in one marker column", async () => {
    const app = await screen();
    await chooseCommand(app, "settings");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    const lines = app.lastFrame()!.split("\n");
    const applied = lines.find((line) => line.includes("✓ 跟随终端"));
    const selected = lines.find((line) => line.includes("› 深色"));
    expect(applied).toBeDefined();
    expect(selected).toBeDefined();
    expect(applied!.indexOf("✓")).toBe(selected!.indexOf("›"));
    expect(applied!.indexOf("跟随终端")).toBe(selected!.indexOf("深色"));
    await app.key("\r");
    await app.key("\u001b[B");
    expect(app.lastFrame()).toContain("✓ 深色");
    expect(app.lastFrame()).toContain("› 浅色");
  });
});

describe("page shell", () => {
  it("starts in chat, keeps drafts across navigation and labels unavailable pages", async () => {
    const app = await screen();
    expect(app.lastFrame()).toContain("通用对话");
    await app.key("中文👩‍💻草稿");
    await app.mouse({ kind: "click", x: 9, y: workspaceLayout(100, 24).navigation.y });
    expect(app.lastFrame()).toContain("姓名：________");
    expect(app.lastFrame()).toContain("中文👩‍💻草稿");
    await app.mouse({ kind: "click", x: 15, y: workspaceLayout(100, 24).navigation.y });
    expect(app.lastFrame()).toContain("岗位列表");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("中文👩‍💻草稿");
    expect(app.lastFrame()).not.toContain("焦点：");
    expect(app.lastFrame()).not.toContain("┌");
  });
  it.each([
    [120, 36],
    [80, 24],
    [60, 18],
    [24, 12],
  ])("fits %ix%i and restores state after a tiny window", async (columns, rows) => {
    const app = await screen();
    await app.key("保留👩‍💻");
    await app.resize(columns, rows);
    const frame = app.lastFrame() ?? "";
    expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
    expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
      columns,
    );
    if (columns < 40) expect(frame).toContain("更多");
    await app.resize(15, 8);
    expect(app.lastFrame()).toContain("请放大");
    await app.resize(columns, rows);
    expect(app.lastFrame()).toContain("保留👩‍💻");
  });
  it("preserves legacy self-assessment without guessing a grade", async () => {
    store.saveManual({ type: "skill", name: "Docker", selfAssessment: "深入掌握" });
    const app = await screen();
    await chooseCommand(app, "me");
    await app.key("\u001b[F");
    for (let i = 0; i < 12; i++)
      await app.mouse({
        kind: "wheel",
        x: 3,
        y: workspaceLayout(100, 24).content.y,
        direction: -1,
      });
    for (let i = 0; i < 12 && !app.lastFrame()?.includes("待分级"); i++)
      await app.mouse({ kind: "wheel", x: 3, y: workspaceLayout(100, 24).content.y, direction: 1 });
    expect(app.lastFrame()).toContain("待分级");
    expect(store.listFacts()[0]?.content).not.toHaveProperty("level");
  });
  it("isolates command overlay and keeps chat input distinct from profile values", async () => {
    const app = await screen();
    await chooseCommand(app, "personal");
    await app.key("本人姓名");
    await app.key("\u0010");
    await app.key(paste("不能穿透"));
    await app.key("\u001b");
    expect(app.lastFrame()).not.toContain("不能穿透");
    const layout = workspaceLayout(100, 24);
    await app.mouse({ kind: "click", x: layout.editor.x, y: layout.editor.y });
    await app.key("新聊天草稿");
    expect(store.listFacts()[0]?.content).toMatchObject({ value: "本人姓名" });
    expect(app.lastFrame()).toContain("新聊天草稿");
  });
  it("wheel scrolls only its viewport and does not steal input focus", async () => {
    const app = await screen();
    await app.key("/demo");
    await app.key("\r");
    await app.tick(5000);
    const layout = workspaceLayout(100, 24);
    await app.mouse({ kind: "wheel", x: layout.content.x, y: layout.content.y, direction: 1 });
    await app.key("仍在输入");
    expect(app.lastFrame()).toContain("仍在输入");
    expect(app.lastFrame()).not.toContain("通用对话 · 未配置模型");
  });
});

// Direct editing, drafts, undo and six-section layout are covered in profile/page.test.tsx.
async function chooseCommand(app: Awaited<ReturnType<typeof screen>>, id: string) {
  await app.key("\u0010");
  const targetIndex = commands.findIndex((command) => command.id === id);
  // The command list retains its scroll position. Move from the visible rows
  // so setup does not queue a separate React update for every arrow key.
  for (let step = 0; step < commands.length; step++) {
    const visible = (app.lastFrame() ?? "").split("\n").flatMap((line, y) => {
      const name = /\/([a-z-]+)[ …]/.exec(line)?.[1];
      return name ? [{ name, y }] : [];
    });
    const target = visible.find((command) => command.name === id);
    if (target) {
      await app.mouse({ kind: "click", x: 3, y: target.y });
      return;
    }
    const first = visible[0];
    if (!first) break;
    const firstIndex = commands.findIndex((command) => command.id === first.name);
    await app.mouse({
      kind: "wheel",
      x: 3,
      y: first.y,
      direction: targetIndex < firstIndex ? -1 : 1,
    });
  }
  throw new Error(`Missing visible command /${id}\n${app.lastFrame()}`);
}
it("restores submitted messages, command history and a pending panel without running restored commands or executions", async () => {
  const first = await screen();
  await first.key("已发送全文");
  await chooseCommand(first, "demo-send");
  await chooseCommand(first, "demo-panel");
  await first.key("\r");
  await act(async () => {
    cleanup();
  });
  const second = await screen();
  expect(second.lastFrame()).toContain("已发送全文");
  expect(second.lastFrame()).toContain("已中断");
  expect(second.lastFrame()).toContain("项待处理");
  await second.tick(5000);
  expect(second.lastFrame()).toContain("已中断");
  await second.key("\u001b[A");
  expect(second.lastFrame()).toContain("已发送全文");
  await chooseCommand(second, "demo-panel");
  await second.key("\u001b[D");
  expect(second.lastFrame()).toContain("项目选择与排序");
});
it("restores unsent drafts without adding history and clears input history explicitly", async () => {
  const first = await screen();
  await first.key("未发送草稿");
  await chooseCommand(first, "settings");
  expect(store.openGeneralSession().history).toEqual([]);
  await act(async () => {
    cleanup();
  });
  const second = await screen();
  expect(second.lastFrame()).toContain("未发送草稿");
  await second.key("\u0001");
  await second.key("/settings");
  await second.key("\r");
  expect(store.getSession(store.openGeneralSession().id)?.history).toEqual(["/settings"]);
  await chooseCommand(second, "clear-history");
  expect(store.openGeneralSession().history).toEqual([]);
});
describe("chat input and temporary conversation", () => {
  it("uses Enter to send, Ctrl+J and Shift+Enter to add lines, and keeps an unconfigured message", async () => {
    const app = await screen();
    await app.key("第一行");
    await app.key("\n");
    await app.key("第二行");
    await app.key("\u001b[13;2u");
    await app.key("第三行");
    expect(app.lastFrame()).toContain("第一行\n");
    await app.key("\r");
    expect(app.lastFrame()).toContain("未配置模型；输入已保留");
    expect(app.lastFrame()).toContain("第三行");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("folds pasted commands, edits full content, sends full text only in explicit simulation", async () => {
    const app = await screen();
    const text = "一\n二\n三\n四\n五\n/quit";
    await app.key(paste(text));
    expect(app.lastFrame()).toContain("[Pasted text #1 +6 lines]");
    expect(store.listFacts()).toHaveLength(0);
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("保存编辑 Ctrl+S");
    await app.key("末尾");
    await app.key("\u0013");
    expect(app.lastFrame()).toContain("Pasted text");
    await chooseCommand(app, "demo-send");
    await app.tick(60);
    expect(app.lastFrame()).toContain("/quit末尾");
    expect(app.lastFrame()).not.toContain("Pasted text");
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key("草稿");
    await app.key("\u001b[A");
    expect(app.lastFrame()).toContain("Pasted text");
  });
  it("positions a text click at a whole Chinese/emoji glyph", async () => {
    const app = await screen();
    await app.key("中👩‍💻文");
    await app.mouse({ kind: "click", x: 6, y: 21 });
    await app.key("插");
    expect(app.lastFrame()).toContain("中插👩‍💻文");
  });
  it("splits a business page in half, summarizes completion, and keeps active reading expanded", async () => {
    const app = await screen();
    await app.key("/me");
    await app.key("\r");
    await chooseCommand(app, "demo");
    expect(app.lastFrame()).toContain("── 对话");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("已完成 · 查看回复");
    expect(app.lastFrame()).not.toContain("── 对话");
    await chooseCommand(app, "demo");
    await app.tick(1700);
    await app.mouse({ kind: "wheel", x: 3, y: 16, direction: -1 });
    const before = app
      .lastFrame()
      ?.split("── 对话")[1]
      ?.split("─".repeat(20))[0]
      ?.replace(/生成中|已完成/g, "状态");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("── 对话");
    expect(
      app
        .lastFrame()
        ?.split("── 对话")[1]
        ?.split("─".repeat(20))[0]
        ?.replace(/生成中|已完成/g, "状态"),
    ).toBe(before);
  });
  it("background completion does not unfold another page, steal focus or clear drafts", async () => {
    const app = await screen();
    await app.key("/me");
    await app.key("\r");
    await chooseCommand(app, "demo");
    await app.mouse({ kind: "click", x: 15, y: workspaceLayout(100, 24).navigation.y });
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key("保留后台草稿");
    await app.tick(5000);
    expect(app.lastFrame()).toContain("岗位列表");
    expect(app.lastFrame()).toContain("保留后台草稿");
    expect(app.lastFrame()).not.toContain("── 对话");
    await app.key("继续");
    expect(app.lastFrame()).toContain("保留后台草稿继续");
  });
});

function captureFrame(
  app: Awaited<ReturnType<typeof screen>>,
  name: string,
  columns: number,
  rows: number,
) {
  const frame = app.lastFrame() ?? "";
  expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
  expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
    columns,
  );
  if (process.env.DAIJOB_CAPTURE_DIR) {
    mkdirSync(process.env.DAIJOB_CAPTURE_DIR, { recursive: true });
    writeFileSync(
      join(process.env.DAIJOB_CAPTURE_DIR, `${name}-${columns}x${rows}.json`),
      JSON.stringify(
        { columns, rows, theme: name.match(/-(dark|light|none)$/)?.[1] ?? "dark", frame },
        null,
        2,
      ),
    );
  }
}
it.each([
  [120, 36],
  [80, 24],
  [60, 18],
  [24, 12],
])("renders readable profile and conversation frames at %ix%i", async (columns, rows) => {
  const app = await screen();
  await app.resize(columns, rows);
  captureFrame(app, "home", columns, rows);
  await app.key("/project");
  await app.key("\r");
  await app.key("招聘管理系统👩‍💻");
  await app.key("\r");
  await app.key("前端开发");
  await app.key("\r");
  await app.key("开发职位管理与候选人筛选模块");
  captureFrame(app, "form", columns, rows);
  await app.key("\u001b");
  await chooseCommand(app, "demo");
  await app.tick(700);
  captureFrame(app, "conversation", columns, rows);
});

async function clickText(app: Awaited<ReturnType<typeof screen>>, text: string) {
  const lines = (app.lastFrame() ?? "").split("\n");
  const y = lines.findIndex((line) => line.includes(text));
  if (y < 0) throw new Error(`Missing visible action ${text}\n${app.lastFrame()}`);
  const line = lines[y] ?? "";
  await app.mouse({ kind: "click", x: stringWidth(line.slice(0, line.indexOf(text))), y });
}
describe("generic interaction panel", () => {
  it("handles single, multiple, self-writing and 8 changes then confirms only the simulation", async () => {
    const app = await screen();
    await app.key("/demo-panel");
    await app.key("\r");
    expect(app.lastFrame()).toContain("本地测试面板");
    await app.key("\r");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("\u001b[B");
    await app.key("\u001b[B");
    await app.key("\r");
    await app.key("只突出真实贡献");
    await app.key("\n");
    await app.key("不补造事实");
    await app.key("\r");
    for (let i = 1; i <= 8; i++) {
      if (i === 2) {
        await app.key("\u001b[B");
        await app.key("\r");
        await app.key("\u0015");
        await app.key("本人编辑后的建议");
        await app.key("\r");
      } else if (i >= 6) {
        await app.key("\u001b[B");
        await app.key("\u001b[B");
        await app.key("\r");
      } else await app.key("\r");
    }
    expect(app.lastFrame()).toContain("保留 5 项修改");
    expect(app.lastFrame()).toContain("排除 3 项");
    expect(app.lastFrame()).toContain("本人编辑后的建议");
    expect(store.listFacts()).toHaveLength(0);
    await clickText(app, "确认模拟");
    await clickText(app, "返回页面");
    expect(app.lastFrame()).toContain("已完成（模拟）");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("keeps ordinary and discussion drafts separate and preserves progress through revised plans", async () => {
    const app = await screen();
    await app.key("普通草稿");
    await chooseCommand(app, "demo-panel");
    await app.key("\r");
    await clickText(app, "讨论");
    expect(app.lastFrame()).not.toContain("› 普通草稿");
    await app.key("讨论草稿");
    await chooseCommand(app, "demo-revise");
    expect(app.lastFrame()).toContain("新版本");
    await clickText(app, "返回问题");
    expect(app.lastFrame()).toContain("v2");
    await app.key("\u001b[D");
    expect(app.lastFrame()).toContain("✓ 项目选择与排序");
    await app.key("\u001b[C");
    expect(app.lastFrame()).toContain("内容变化，待核对");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("普通草稿");
    await chooseCommand(app, "demo-panel");
    await clickText(app, "讨论");
    expect(app.lastFrame()).toContain("讨论草稿");
  });
  it("isolates background mouse/keys, preserves text edits across switching and small windows", async () => {
    const app = await screen();
    await app.key("底部原草稿");
    await chooseCommand(app, "demo-panel");
    await app.mouse({ kind: "click", x: 9, y: workspaceLayout(100, 24).navigation.y });
    expect(app.lastFrame()).toContain("本地测试面板");
    await app.key("\u001b[C");
    await app.key("\u001b[C");
    await app.key("未记录回答👩‍💻");
    await app.resize(20, 10);
    await app.key("不会输入");
    await app.resize(24, 12);
    expect(app.lastFrame()).toContain("未记录回答👩‍💻");
    await app.key("\u001b");
    await app.key("\u001b[D");
    await app.key("\u001b[C");
    await clickText(app, "编辑回答");
    expect(app.lastFrame()).toContain("未记录回答👩‍💻");
    await app.resize(100, 24);
    await app.key("\u001b");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("底部原草稿");
    expect(app.lastFrame()).not.toContain("不会输入");
  });
  it("blocks incomplete final submission and separates returning from abandoning", async () => {
    const app = await screen();
    await app.key("/demo-panel");
    await app.key("\r");
    await app.key("\u0013");
    await clickText(app, "确认模拟");
    expect(app.lastFrame()).toContain("仍有待回答");
    await clickText(app, "放弃本次计划");
    expect(app.lastFrame()).toContain("放弃整份计划？");
    await app.key("\u001b");
    expect(app.lastFrame()).toContain("确认模拟");
    await clickText(app, "放弃本次计划");
    await clickText(app, "确认放弃");
    expect(app.lastFrame()).toContain("已放弃");
    expect(store.listFacts()).toHaveLength(0);
  });
  it.each([
    [120, 36],
    [80, 24],
    [60, 18],
    [24, 12],
  ])("keeps question navigation and final actions within %ix%i", async (columns, rows) => {
    const app = await screen();
    await app.resize(columns, rows);
    await app.key("/demo-panel");
    await app.key("\r");
    captureFrame(app, "panel", columns, rows);
    await app.key("\u0013");
    captureFrame(app, "summary", columns, rows);
    expect(app.lastFrame()).toContain("确认模拟");
    expect(app.lastFrame()).toContain("放弃本次计划");
  });
});

it("keeps profile editing and shared chat visible at minimum size", async () => {
  const app = await screen();
  await app.resize(24, 12);
  await chooseCommand(app, "project");
  await app.key("最小项目");
  await chooseCommand(app, "demo");
  captureFrame(app, "profile-conversation", 24, 12);
  expect(app.lastFrame()).toContain("对话");
  expect(store.listFacts()[0]?.content).toMatchObject({ name: "最小项目" });
});
it("returns from an expanded source to the same panel question and selection", async () => {
  const app = await screen();
  await app.key("/demo-panel");
  await app.key("\r");
  await app.key("\u001b[C");
  await app.key("\u001b[C");
  await app.key("\u001b");
  await app.key("\u001b[C");
  await clickText(app, "查看来源片段");
  expect(app.lastFrame()).toContain("原文片段");
  await app.key("\u001b");
  expect(app.lastFrame()).toContain("修改 1：精简项目表述");
  expect(app.lastFrame()).toContain("接受建议");
});

it("keeps a pending profile field stable while a background reply completes", async () => {
  const app = await screen();
  await chooseCommand(app, "project");
  await app.key("稳定项目");
  await chooseCommand(app, "demo");
  await app.tick(5000);
  expect(store.listFacts()[0]?.content).toMatchObject({ name: "稳定项目" });
  expect(app.lastFrame()).toContain("稳定项目");
});
it("flushes on the first chat click and preserves a separate chat draft", async () => {
  const app = await screen();
  await app.key("聊天草稿");
  await chooseCommand(app, "personal");
  await app.key("姓名");
  expect(app.lastFrame()).toContain("聊天草稿");
  const layout = workspaceLayout(100, 24);
  await app.mouse({ kind: "click", x: layout.editor.x, y: layout.editor.y });
  expect(store.listFacts()[0]?.content).toMatchObject({ value: "姓名" });
  for (const page of ["jobs", "resume", "settings", "me"]) {
    await chooseCommand(app, page);
    expect(app.lastFrame()).toContain("聊天草稿");
  }
});
it("locates a long-text click in the manually scrolled viewport", async () => {
  const app = await screen();
  await app.key(
    paste(Array.from({ length: 20 }, (_, i) => `行${String(i + 1).padStart(2, "0")}`).join("\n")),
  );
  await app.key("\u000f");
  const layout = workspaceLayout(100, 24);
  await app.mouse({ kind: "wheel", x: layout.content.x + 1, y: layout.content.y, direction: -1 });
  const firstVisible = app.lastFrame()!.split("\n")[layout.content.y]!.trim();
  expect(firstVisible).toMatch(/^行\d{2}$/);
  await app.mouse({ kind: "click", x: layout.content.x, y: layout.content.y });
  await app.key("X");
  expect(app.lastFrame()).toContain(`X${firstVisible}`);
});

describe("milestone draft acceptance", () => {
  const block = (prefix: string) => Array.from({ length: 6 }, (_, i) => `${prefix}${i}`).join("\n");
  it("does not reuse a suspended block editor in the next message", async () => {
    const app = await screen();
    await app.key(paste(block("旧")));
    await app.key("\u000f");
    await app.key("未保存旧编辑");
    await app.key("\u001b");
    await chooseCommand(app, "demo-send");
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key(paste(block("新")));
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("新0");
    expect(app.lastFrame()).not.toContain("未保存旧编辑");
  });
  it("keeps separate suspended edits for two blocks and question discussions", async () => {
    const app = await screen();
    await app.key(paste(block("甲")));
    await app.key("\u000f");
    await app.key("甲草稿");
    await app.key("\u001b");
    await app.key(paste(block("乙")));
    await app.key("\u000f");
    await app.key("乙草稿");
    await app.key("\u001b");
    await app.key("\u001b[D");
    await app.key("\u001b[D");
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("甲草稿");
    await app.key("\u001b");
    await chooseCommand(app, "demo-panel");
    await clickText(app, "讨论");
    await app.key(paste(block("讨论")));
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("讨论0");
    expect(app.lastFrame()).not.toContain("甲草稿");
    await app.key("讨论编辑");
    await app.key("\u001b");
    await clickText(app, "返回问题");
    await app.key("\u001b");
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("甲草稿");
  });
});

it.each([
  ["demo-fail", "失败"],
  ["demo-interrupt", "已中断"],
  ["cancel", "已停止"],
] as const)(
  "summarizes %s, retains partial output and leaves drafts intact",
  async (command, status) => {
    const app = await screen();
    await app.key("/me");
    await app.key("\r");
    await chooseCommand(app, "demo");
    await app.tick(500);
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.key("状态测试草稿");
    await chooseCommand(app, command);
    expect(app.lastFrame()).toContain(`${status} · 查看回复`);
    expect(app.lastFrame()).not.toContain("── 对话");
    expect(app.lastFrame()).toContain("状态测试草稿");
    for (const [columns, rows] of [
      [120, 36],
      [80, 24],
      [60, 18],
      [24, 12],
    ] as const) {
      await app.resize(columns, rows);
      captureFrame(app, `state-${command}`, columns, rows);
      expect(app.lastFrame()).toContain("状态测试草稿");
    }
    await app.resize(100, 24);
    await clickText(app, "查看回复");
    await app.mouse({ kind: "wheel", x: 3, y: 15, direction: -1 });
    expect(app.lastFrame()).toContain(`本地模拟 · ${status}`);
    const stopped = app.lastFrame();
    await app.tick(6000);
    expect(app.lastFrame()).toBe(stopped);
    expect(app.lastFrame()).not.toContain("已完成");
    expect(store.listFacts()).toHaveLength(0);
  },
);

it("does not report stopping a simulation that already succeeded", async () => {
  const app = await screen();
  await chooseCommand(app, "demo");
  await app.tick(6000);
  await chooseCommand(app, "cancel");
  expect(app.lastFrame()).toContain("当前没有进行中的模拟");
  expect(app.lastFrame()).not.toContain("已停止模拟");
});

it("keeps the long-text viewport local to the pointer and restores it after resize", async () => {
  const app = await screen();
  await app.resize(80, 24);
  await app.key(
    paste(
      Array.from({ length: 158 }, (_, i) => `JD${String(i + 1).padStart(3, "0")} 中👩‍💻`).join("\n"),
    ),
  );
  expect(app.lastFrame()).toContain("#1 +158 lines");
  await app.key("\u000f");
  expect(app.lastFrame()).toContain("JD158");
  const before = app.lastFrame();
  await app.mouse({ kind: "click", x: 0, y: 19 });
  expect(app.lastFrame()).toBe(before);
  await app.mouse({ kind: "wheel", x: 4, y: 21, direction: -1 });
  expect(app.lastFrame()).toBe(before);
  await app.mouse({ kind: "wheel", x: 3, y: 4, direction: -1 });
  const scrolled = app.lastFrame();
  expect(scrolled).not.toBe(before);
  await app.resize(18, 9);
  expect(app.lastFrame()).toContain("请放大");
  await app.resize(80, 24);
  expect(app.lastFrame()).toBe(scrolled);
  await app.key("\u001b");
  await app.key("\u000f");
  expect(app.lastFrame()).toBe(scrolled);
  await app.key("（核对）");
  await app.key("\u0013");
  await chooseCommand(app, "demo-send");
  expect(app.lastFrame()).toContain("JD158 中👩‍💻（核对）");
  expect(app.lastFrame()).not.toContain("Pasted text");
});

describe("Windows Terminal acceptance feedback", () => {
  it("selects all Unicode input, copies it without exiting, then replaces the selection", async () => {
    const write = vi.fn(async () => {});
    const app = await screen({ read: async () => "", write });
    await app.key("中文👩‍💻 alpha beta");
    await app.key("\u0001");
    await app.key("\u0003");
    expect(write).toHaveBeenCalledWith("中文👩‍💻 alpha beta");
    expect(app.lastFrame()).toContain("已复制选中文本");
    await app.key("替换");
    expect(app.lastFrame()).toContain("替换");
    expect(app.lastFrame()).not.toContain("alpha");
  });
  it("drags a selection by whole glyphs in chat and replaces only that selection", async () => {
    const app = await screen();
    await app.key("中👩‍💻文abc");
    await app.mouse({ kind: "click", x: 4, y: 21 });
    await app.mouse({ kind: "drag", x: 8, y: 21 });
    await app.mouse({ kind: "up", x: 8, y: 21 });
    await app.key("替");
    expect(app.lastFrame()).toContain("替文abc");
    expect(app.lastFrame()).not.toContain("👩‍💻");
  });
  it("right-click pastes into the active input without interpreting embedded commands", async () => {
    const read = vi.fn(async () => "一\n二\n三\n四\n五\n/quit\u0003");
    const app = await screen({ read, write: async () => {} });
    expect(read).not.toHaveBeenCalled();
    await app.mouse({ kind: "right-click", x: 6, y: 21 });
    expect(read).toHaveBeenCalledOnce();
    expect(app.lastFrame()).toContain("#1 +6 lines");
    await app.key("\u000f");
    expect(app.lastFrame()).toContain("/quit");
    expect(store.listFacts()).toHaveLength(0);
  });
  it("ignores clipboard shortcut key releases", async () => {
    const read = vi.fn(async () => "只粘贴一次");
    const app = await screen({ read, write: async () => {} });
    await app.key("\u001b[118;5:1u");
    await app.key("\u001b[118;5:3u");
    expect(read).toHaveBeenCalledOnce();
    expect(app.lastFrame()).toContain("只粘贴一次");
    expect(app.lastFrame()).not.toContain("只粘贴一次只粘贴一次");
  });
  it("does not paste a delayed clipboard result after navigation changes the target", async () => {
    let resolve: (text: string) => void = () => {};
    const app = await screen({
      read: () =>
        new Promise<string>((done) => {
          resolve = done;
        }),
      write: async () => {},
    });
    await app.mouse({ kind: "right-click", x: 6, y: 21 });
    await app.key("\t");
    await act(async () => {
      resolve("不能进入新页面");
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(app.lastFrame()).toContain("请重新粘贴");
    expect(app.lastFrame()).not.toContain("不能进入新页面");
  });
  it("reports unavailable clipboard access and preserves the draft", async () => {
    const app = await screen({
      read: async () => {
        throw new Error("unavailable");
      },
      write: async () => {},
    });
    await app.key("保留内容");
    await app.mouse({ kind: "right-click", x: 6, y: 21 });
    expect(app.lastFrame()).toContain("读取剪贴板失败");
    expect(app.lastFrame()).toContain("保留内容");
  });
  it.each([
    [80, 24],
    [24, 12],
  ])("Tab cycles every navigation page at %ix%i while preserving drafts", async (columns, rows) => {
    const app = await screen();
    await app.resize(columns, rows);
    await app.key("导航草稿");
    for (const text of ["姓名：________", "岗位列表", "简历列表", "显示设置", "通用对话"]) {
      await app.key("\t");
      expect(app.lastFrame()).toContain(text);
      expect(app.lastFrame()).toContain("导航草稿");
    }
    await app.key("\u001b[Z");
    expect(app.lastFrame()).toContain("显示设置");
    await app.key("\u001b[D");
    expect(app.lastFrame()).toContain("简历列表");
    await app.key("\u001b[C");
    expect(app.lastFrame()).toContain("显示设置");
  });
  it("uses Tab to flush a selected profile field and preserves Unicode replacement", async () => {
    const app = await screen();
    await chooseCommand(app, "personal");
    await app.key("原名称");
    await app.key("\u0001");
    await app.key("新名称👩‍💻");
    await app.key("\t");
    expect(app.lastFrame()).toContain("岗位列表");
    expect(store.listFacts()[0]?.content).toMatchObject({ value: "新名称👩‍💻" });
    await chooseCommand(app, "personal");
    expect(app.lastFrame()).toContain("新名称👩‍💻");
  });
  it("copies the full selected folded content and keeps selection scoped to the current discussion", async () => {
    const write = vi.fn(async () => {});
    const app = await screen({ read: async () => "", write });
    const text = Array.from({ length: 158 }, (_, i) => `JD${i}`).join("\n");
    await app.key(paste(text));
    await app.key("\u0001");
    await app.key("\u0003");
    expect(write).toHaveBeenLastCalledWith(text);
    await chooseCommand(app, "demo-panel");
    await app.key("\u001b[C");
    await app.key("\u001b[C");
    await app.key("面板文字");
    await app.key("\u0001");
    await app.key("\u0003");
    expect(write).toHaveBeenLastCalledWith("面板文字");
    await app.key("面板替换");
    expect(app.lastFrame()).toContain("面板替换");
    expect(app.lastFrame()).not.toContain("面板文字");
  });
});

function requirementsFixture() {
  const text = "熟悉 Vue；TypeScript 加分；本科；团队协作";
  const job = store.createJob("要求岗位", {
    text,
    material: [{ kind: "text", text, importMethod: "paste" }],
    transcriptions: [],
  });
  const document = { kind: "job" as const, id: job.id, revision: job.revision };
  const items: Requirement[] = ["Vue", "TypeScript", "团队协作"].map((quote, i) => ({
    id: `r${i}`,
    category: i === 1 ? "preferred" : i === 2 ? "responsibility" : "required",
    basis: i === 2 ? "inferred" : "explicit",
    text: quote,
    reason: "请核对原文和推断",
    citations: [
      { document, start: text.indexOf(quote), end: text.indexOf(quote) + quote.length, quote },
    ],
  }));
  return { job, items };
}
function requirementsProvider() {
  store.saveProvider({
    type: "openai-compatible",
    endpoint: "https://example.test/v1",
    model: "test",
    credential: { kind: "none" },
    sendingScope: "conversation",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "unknown",
    },
  });
}
it("P2.2 generates, edits, deletes, discusses, supplements and uniformly confirms only the owning job", async () => {
  requirementsProvider();
  const { job, items } = requirementsFixture();
  let calls = 0;
  const stream: ProviderStream = async function* (request) {
    calls++;
    expect(request.purpose).toBe("job-requirements");
    expect(request.facts).toEqual([]);
    if (calls === 2) expect(request.instruction).toContain("熟悉 Vue 开发");
    yield {
      type: "result",
      result: {
        kind: "job-requirements",
        text: "岗位要求待核对",
        items:
          calls === 1
            ? items
            : items.map((item) =>
                item.id === "r2" ? { ...item, basis: "explicit", text: "需要团队协作能力" } : item,
              ),
        questions: [],
      },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "要求岗位");
  await chooseCommand(app, "analyze-jd");
  expect(calls).toBe(1);
  expect(store.getJob(job.id)?.requirements).toBeNull();
  expect(store.getSession(job.sessionId)?.tasks.at(-1)?.task.state.status).toBe("succeeded");
  await chooseCommand(app, "requirements");
  await app.key("\u001b[B");
  await app.key("\r");
  await app.key("\u0001");
  await app.key(paste(requirementText(items[0]!).replace("要求：Vue", "要求：熟悉 Vue 开发")));
  await app.key("\r");
  await app.key("\u001b[B".repeat(2));
  await app.key("\r");
  expect(
    store.getSession(job.sessionId)?.interaction?.progress["requirement/r1"]?.answer,
  ).toMatchObject({ decision: "exclude" });
  await clickText(app, "讨论");
  await app.key("请明确团队协作只是推断");
  await app.key("\r");
  expect(calls).toBe(2);
  const revised = store.getSession(job.sessionId)!;
  expect(revised.interaction?.progress["requirement/r0"]?.answer).toMatchObject({
    decision: "edit",
  });
  expect(revised.interaction?.progress["requirement/r1"]?.answer).toMatchObject({
    decision: "exclude",
  });
  expect(revised.interaction?.progress["requirement/r2"]?.answer).toBeNull();
  expect(revised.requirementsReview?.items[2]?.basis).toBe("inferred");
  await chooseCommand(app, "plan");
  await app.key("\r");
  await clickText(app, "编辑回答");
  await app.key(paste("分类：硬性条件\n依据：JD 明示\n要求：本科\n原文：本科"));
  await app.key("\r");
  captureFrame(app, "requirements-summary-dark", 100, 24);
  expect(app.lastFrame()).toContain("确认并保存岗位要求");
  await clickText(app, "确认并保存岗位要求");
  const saved = store.getJob(job.id)!;
  expect(saved.requirements?.items.map((item) => item.text)).toEqual([
    "熟悉 Vue 开发",
    "需要团队协作能力",
    "本科",
  ]);
  expect(saved.requirements?.status).toBe("confirmed");
  expect(store.listFacts()).toEqual([]);
  captureFrame(app, "requirements-confirmed-dark", 100, 24);
}, 15000);
it.each(["dark", "light", "none"] as const)(
  "P2.2 retains manual drafts and review controls through small windows and restart (%s)",
  async (theme) => {
    const { job, items } = requirementsFixture();
    const review = prepareRequirements(job, store.requirementDocuments(job), items, []);
    store.saveSession({
      ...store.openJobSession(job.id),
      requirementsReview: review,
      interaction: requirementsInteraction(review),
    });
    const app = await screen();
    if (theme !== "dark") {
      await chooseCommand(app, "settings");
      await clickText(app, theme === "light" ? "浅色" : "无彩色");
    }
    await chooseCommand(app, "jobs");
    await clickText(app, "要求岗位");
    await chooseCommand(app, "requirements");
    for (const [columns, rows] of [
      [120, 36],
      [80, 24],
      [60, 18],
      [24, 12],
    ]) {
      await app.resize(columns!, rows!);
      for (let i = 0; i <= items.length; i++) await app.key("\u001b[D");
      captureFrame(app, `requirements-review-${theme}`, columns!, rows!);
      await app.key("\u0013");
      captureFrame(app, `requirements-summary-${theme}`, columns!, rows!);
      expect(app.lastFrame()).toContain("确认并保存岗位要求");
      await app.key("\u001b[D");
    }
    await app.resize(100, 24);
    await app.key("\u001b");
    await chooseCommand(app, "requirements");
    await app.key("\u0013");
    await clickText(app, "确认并保存岗位要求");
    expect(store.getJob(job.id)?.requirements).toBeNull();
    expect(store.getSession(job.sessionId)?.interaction?.error).toContain("待回答");
    await act(async () => app.unmount());
    const reopened = await screen();
    await chooseCommand(reopened, "jobs");
    await clickText(reopened, "要求岗位");
    await chooseCommand(reopened, "requirements");
    expect(store.getSession(job.sessionId)?.requirementsReview?.id).toBe(review.id);
    expect(reopened.lastFrame()).toContain("确认并保存岗位要求");
  },
  15000,
);
it("P2.2 offers manual additions without a provider and never submits them before final confirmation", async () => {
  const { job } = requirementsFixture();
  const app = await screen();
  await chooseCommand(app, "jobs");
  await clickText(app, "要求岗位");
  await chooseCommand(app, "analyze-jd");
  expect(app.lastFrame()).toContain("未配置模型");
  await chooseCommand(app, "requirements");
  await clickText(app, "编辑回答");
  await app.key(paste("分类：必需项\n依据：JD 明示\n要求：Vue\n原文：Vue"));
  await app.key("\u001b");
  await app.key("\u001b");
  await act(async () => app.unmount());
  const reopened = await screen();
  await chooseCommand(reopened, "jobs");
  await clickText(reopened, "要求岗位");
  await chooseCommand(reopened, "requirements");
  await clickText(reopened, "编辑回答");
  expect(reopened.lastFrame()).toContain("要求：Vue");
  await reopened.key("\r");
  expect(store.getJob(job.id)?.requirements).toBeNull();
  await clickText(reopened, "确认并保存岗位要求");
  expect(store.getJob(job.id)?.requirements?.items).toHaveLength(1);
  expect(store.getSession(job.sessionId)?.tasks).toEqual([]);
}, 15000);
it("P2.2 background requirement completion stays with its job and leaves the active page unchanged", async () => {
  requirementsProvider();
  const { job, items } = requirementsFixture();
  const other = store.createJob("其他岗位");
  let release: (() => void) | undefined;
  const stream: ProviderStream = async function* () {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    yield {
      type: "result",
      result: { kind: "job-requirements", text: "原岗位要求", items, questions: [] },
    };
  };
  const app = await screen(undefined, undefined, stream);
  await chooseCommand(app, "jobs");
  await clickText(app, "要求岗位");
  await chooseCommand(app, "analyze-jd");
  await clickText(app, "返回岗位列表");
  await clickText(app, "其他岗位");
  await chooseCommand(app, "me");
  await app.key("其他岗位的草稿");
  const frame = app.lastFrame();
  await act(async () => {
    release?.();
    await vi.advanceTimersByTimeAsync(50);
  });
  expect(app.lastFrame()).toBe(frame);
  expect(store.getSession(job.sessionId)?.requirementsReview?.items).toHaveLength(3);
  expect(store.getSession(other.sessionId)?.requirementsReview).toBeNull();
  expect(store.getJob(job.id)?.requirements).toBeNull();
}, 15000);

function confirmRetrievalFixture(text = "JS 项目经验") {
  const job = store.createJob("匹配岗位", {
    text,
    material: [{ kind: "text", text, importMethod: "typed" }],
    transcriptions: [],
  });
  const docs = store.requirementDocuments(job);
  const review = prepareRequirements(
    job,
    docs,
    [
      {
        id: "requirement",
        text,
        category: "required",
        basis: "explicit",
        reason: "用户核对",
        citations: [{ document: docs[0]!.ref, start: 0, end: text.length, quote: text }],
      },
    ],
    [],
  );
  let panel = requirementsInteraction(review);
  for (const q of panel.plan.questions)
    if (q.kind === "change")
      panel = answerQuestion(panel, q.id, { kind: "change", decision: "accept", text: q.after });
  panel = visitQuestion(panel, panel.plan.questions.length);
  const session = store.saveSession({
    ...store.openJobSession(job.id),
    requirementsReview: review,
    interaction: panel,
  });
  store.submitRequirementsReview(session, review.revision);
  return store.getJob(job.id)!;
}
async function scrollToText(
  app: Awaited<ReturnType<typeof screen>>,
  text: string,
  direction: -1 | 1 = 1,
) {
  for (let i = 0; i < 100 && !app.lastFrame()?.includes(text); i++)
    await app.mouse({ kind: "wheel", x: 3, y: 5, direction });
  expect(app.lastFrame()).toContain(text);
}
it.each([
  [100, 30, "dark"],
  [80, 24, "light"],
  [24, 12, "dark"],
  [24, 12, "light"],
] as const)(
  "P2.4 retrieves confirmed facts and opens exact evidence at %ix%i in %s",
  async (columns, rows, theme) => {
    const fact = store.saveManual({
      type: "project",
      name: "中文页面👩‍💻",
      contribution: "使用 JavaScript 实现页面",
    });
    const job = confirmRetrievalFixture();
    const app = await screen();
    await app.resize(columns, rows);
    if (theme === "light") {
      await chooseCommand(app, "settings");
      await clickText(app, "浅色");
    }
    await chooseCommand(app, "jobs");
    await clickText(app, "匹配岗位");
    await scrollToText(app, "分析匹配");
    await clickText(app, "分析匹配");
    captureFrame(app, `retrieval-${theme}`, columns, rows);
    await scrollToText(app, "查看要求 1");
    await clickText(app, "查看要求 1");
    captureFrame(app, `retrieval-jd-${theme}`, columns, rows);
    await scrollToText(app, "JS 项目经验");
    await app.key("\u001b");
    await scrollToText(app, "同义别名");
    captureFrame(app, `retrieval-reasons-${theme}`, columns, rows);
    await scrollToText(app, "查看资料 1.1");
    await clickText(app, "查看资料 1.1");
    captureFrame(app, `retrieval-fact-${theme}`, columns, rows);
    await scrollToText(app, "实现页面");
    expect(store.getFact(fact.id)).toEqual(fact);
    expect(store.getJob(job.id)).toEqual(job);
    await app.key("\u001b");
    await app.key("\u001b");
    await chooseCommand(app, "chat");
    expect(app.lastFrame()).not.toContain("同义别名");
  },
);
it("P2.4 marks stale matches, refreshes missing evidence, and keeps other job results separate", async () => {
  const fact = store.saveManual({ type: "skill", name: "JS", selfAssessment: "基础" });
  confirmRetrievalFixture();
  store.createJob("其他岗位");
  const app = await screen();
  await app.resize(100, 30);
  await chooseCommand(app, "jobs");
  await clickText(app, "匹配岗位");
  await clickText(app, "分析匹配");
  await scrollToText(app, "缺少个人实践");
  store.saveManual({ type: "skill", name: "Rust", selfAssessment: "基础" }, fact);
  await app.resize(101, 30);
  await scrollToText(app, "此结果需重新分析", -1);
  await scrollToText(app, "重新分析相关资料", -1);
  await clickText(app, "重新分析相关资料");
  expect(app.lastFrame()).toContain("资料不足");
  expect(app.lastFrame()).not.toContain("此结果需重新分析");
  await app.key("\u001b");
  await scrollToText(app, "返回岗位列表", -1);
  await clickText(app, "返回岗位列表");
  await clickText(app, "其他岗位");
  expect(app.lastFrame()).not.toContain("资料不足");
});
it("P2.4 follows an image citation to its managed asset and reports opener failure without losing the source", async () => {
  const path = join(directory, "profile.gif");
  writeFileSync(path, Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64"));
  const asset = store.prepareImage(path);
  store.saveImports([{ kind: "image", asset }]);
  const source = store.saveSource({
    id: "image-profile",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: asset.id, revision: 1 } },
    text: "使用 JavaScript 实现页面",
  });
  const fact = store.saveManual({ type: "project", name: "页面", contribution: source.text });
  store.applyProfileChange({
    id: fact.id,
    expectedRevision: fact.revision,
    content: fact.content,
    sources: [
      {
        source: { id: source.id, revision: 1 },
        start: 0,
        end: source.text.length,
        quote: source.text,
      },
    ],
    status: "active",
  });
  confirmRetrievalFixture();
  const opener = vi.fn(async () => {
    throw new Error("图片打开失败");
  });
  const app = await screen(undefined, undefined, undefined, opener);
  await app.resize(100, 30);
  await chooseCommand(app, "jobs");
  await clickText(app, "匹配岗位");
  await clickText(app, "分析匹配");
  await scrollToText(app, "查看资料 1.1");
  await clickText(app, "查看资料 1.1");
  expect(app.lastFrame()).toContain("profile.gif");
  await clickText(app, "打开原始图片");
  expect(opener).toHaveBeenCalledWith(store, asset);
  expect(app.lastFrame()).toContain("图片打开失败");
  expect(app.lastFrame()).toContain("JavaScript");
  captureFrame(app, "retrieval-image-dark", 100, 30);
});
