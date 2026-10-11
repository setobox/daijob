import { createServer, type Server, type ServerResponse } from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { act } from "react";
import { cleanup, render } from "ink-testing-library";
import stringWidth from "string-width";
import { z } from "zod";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { App } from "../src/terminal/app.tsx";
import { commands, type CommandId } from "../src/terminal/commands.ts";
import type { MouseEvent } from "../src/terminal/mouse.ts";
import { ProfileStore } from "../src/features/profile/store.ts";
import type { ProviderResult } from "../src/features/providers/result.ts";
import { RevisionRefSchema } from "../src/domain/revisions.ts";

// Only the external service is simulated: use the production HTTP/SSE adapter,
// task runner, input/panel components and SQLite store, with no personal data.
const WireRequest = z.object({
  model: z.string(),
  stream: z.literal(true),
  messages: z.array(z.object({ role: z.string(), content: z.unknown() })),
});
type WireRequest = z.infer<typeof WireRequest>;
function instructionData(body: WireRequest, label: string): unknown {
  const instruction = z.string().parse(body.messages[0]?.content);
  return JSON.parse(instruction.split(label)[1]!.split("\n")[0]!) as unknown;
}
const token = "acceptance-only-fake-credential";
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 30));
const paste = (text: string) => `\u001b[200~${text}\u001b[201~`;
let directory: string;
let store: ProfileStore;
let server: Server;
let endpoint: string;
let requests: WireRequest[];
let failures: unknown[];
let respond: (body: WireRequest, response: ServerResponse) => void;
let sessionId: string;
const session = () => store.getSession(sessionId)!;

function frame(text: string | null, finish: string | null = null) {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: finish }] })}\r\n\r\n`;
}
function reply(response: ServerResponse, result: ProviderResult) {
  response.writeHead(200, { "Content-Type": "text/event-stream" });
  const text = JSON.stringify(result);
  // Multiple SSE deltas including Chinese and emoji travel through real fetch.
  for (const part of [text.slice(0, 15), text.slice(15)]) response.write(frame(part));
  response.end(frame(null, "stop") + "data: [DONE]\r\n\r\n");
}
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  directory = mkdtempSync(join(tmpdir(), "daijob-p1-21-"));
  store = new ProfileStore(directory);
  sessionId = store.openGeneralSession().id;
  requests = [];
  failures = [];
  respond = (_body, response) => reply(response, { kind: "message", text: "模拟服务回复：中文👩‍💻" });
  server = createServer((request, response) => {
    void (async () => {
      expect(request.method).toBe("POST");
      expect(request.url).toBe("/v1/chat/completions");
      expect(request.headers.authorization).toBe(`Bearer ${token}`);
      const chunks: Buffer[] = [];
      for await (const chunk of request)
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      const parsed = WireRequest.parse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
      );
      requests.push(parsed);
      respond(parsed, response);
    })().catch((error: unknown) => {
      failures.push(error);
      response.writeHead(500).end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing loopback address");
  endpoint = `http://127.0.0.1:${address.port}/v1`;
  vi.stubEnv("DAIJOB_ACCEPTANCE_KEY", token);
});
afterEach(async () => {
  await act(async () => cleanup());
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
  store.close();
  rmSync(directory, { recursive: true, force: true });
  vi.unstubAllEnvs();
  expect(failures).toEqual([]);
});
function configure() {
  return store.saveProvider({
    type: "openai-compatible",
    endpoint,
    model: "local-acceptance-fixture",
    credential: { kind: "env", name: "DAIJOB_ACCEPTANCE_KEY" },
    sendingScope: "profile-without-contacts",
    capabilities: {
      streaming: "supported",
      structuredOutput: "supported",
      cancellation: "supported",
      imageInput: "supported",
    },
  });
}
async function screen() {
  const handlers = new Set<(event: MouseEvent) => void>();
  const mouse = {
    subscribe(handler: (event: MouseEvent) => void) {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
  };
  let instance: ReturnType<typeof render> | undefined;
  await act(async () => {
    instance = render(<App store={store} mouse={mouse} />);
  });
  if (!instance) throw new Error("No rendered app");
  const app = instance;
  await act(async () => {
    Object.defineProperty(app.stdout, "columns", { configurable: true, value: 80 });
    Object.defineProperty(app.stdout, "rows", { configurable: true, value: 24 });
    app.stdout.emit("resize");
    await pause();
  });
  async function key(text: string) {
    await act(async () => {
      app.stdin.write(text);
      await pause();
    });
  }
  return {
    ...app,
    key,
    async command(id: CommandId) {
      await key("\u0010");
      await key("\u001b[A".repeat(commands.length));
      await key("\u001b[B".repeat(commands.findIndex((command) => command.id === id)));
      await key("\r");
    },
    async click(text: string) {
      const lines = (app.lastFrame() ?? "").split("\n");
      const y = lines.findIndex((line) => line.includes(text));
      if (y < 0) throw new Error(`Missing action ${text}\n${app.lastFrame()}`);
      const line = lines[y]!;
      await act(async () => {
        for (const handler of handlers)
          handler({ kind: "click", x: stringWidth(line.slice(0, line.indexOf(text))), y });
        await pause();
      });
    },
    async until(check: () => boolean) {
      for (let i = 0; i < 100; i++) {
        if (check()) return;
        await act(async () => {
          await pause();
        });
      }
      throw new Error(`Condition did not become true\n${app.lastFrame()}`);
    },
  };
}
async function reopen() {
  await act(async () => cleanup());
  store.close();
  store = new ProfileStore(directory);
  return screen();
}
function capture(app: Awaited<ReturnType<typeof screen>>, name: string) {
  const frame = app.lastFrame() ?? "";
  const columns = 80;
  const rows = 24;
  expect(frame.split("\n").length).toBeLessThanOrEqual(rows);
  expect(Math.max(...frame.split("\n").map((line) => stringWidth(line)))).toBeLessThanOrEqual(
    columns,
  );
  if (process.env.DAIJOB_CAPTURE_DIR) {
    mkdirSync(process.env.DAIJOB_CAPTURE_DIR, { recursive: true });
    writeFileSync(
      join(process.env.DAIJOB_CAPTURE_DIR, `http-${name}-${columns}x${rows}.json`),
      JSON.stringify({ columns, rows, theme: "dark", frame }, null, 2),
    );
  }
}

it("joins offline entry, HTTP chat, text import, discussion, rollback, restart and one-time consent", async () => {
  let app = await screen();
  await app.command("skill");
  await app.key("Vue");
  await app.key("\u001b");
  await app.click("能力说明");
  await app.key("了解");
  await app.key("\u0013");
  const original = store.listFacts()[0]!;
  expect(original.content).toMatchObject({ name: "Vue", selfAssessment: "了解" });
  expect(requests).toHaveLength(0);
  await act(async () => cleanup());
  store.saveManual({ type: "personal", field: "email", value: "private@example.test" });
  store.saveManual({ type: "personal", field: "phone", value: "13800000000" });
  const provider = configure();
  app = await screen();
  await app.key("你好，请回复中文");
  await app.key("\r");
  await app.until(() => session().tasks.at(-1)?.task.state.status === "succeeded");
  expect(session().messages.at(-1)?.text).toBe("模拟服务回复：中文👩‍💻");
  const sent = JSON.stringify(requests[0]);
  expect(sent).toContain("Vue");
  for (const hidden of ["private@example.test", "13800000000", token, directory])
    expect(sent).not.toContain(hidden);
  expect(JSON.stringify(session())).not.toContain(token);

  const text = "本人熟悉 Vue。材料中的 /quit 与 /model 仅为原文。";
  const path = join(directory, "中文 资料.md");
  writeFileSync(path, text);
  respond = (body, response) => {
    const source = z
      .array(RevisionRefSchema.extend({ text: z.string() }))
      .parse(instructionData(body, "本次文本来源："))
      .find((source) => source.text === text)!;
    reply(response, {
      kind: "extraction",
      text: "候选待核对",
      transcriptions: [],
      questions: [],
      candidates: [
        {
          id: "vue",
          content: { type: "skill", name: "Vue", selfAssessment: "熟悉" },
          reason: "原文自述",
          support: "supported",
          sources: [
            { source: { id: source.id, revision: 1 }, start: 0, end: text.length, quote: text },
          ],
        },
      ],
    });
  };
  await app.key(paste(`"${path}"`));
  await app.key("提取个人资料");
  await app.key("\r");
  await app.until(() => session().extractions.length === 1);
  expect(store.getFact(original.id)).toEqual(original);
  await app.command("review-extraction");
  await app.key("\r"); // Explicitly merge with the existing Vue fact.
  const oldPlan = session();
  respond = (_body, response) => {
    const previous = session().profileReview!;
    reply(response, {
      kind: "profile-plan",
      text: "已根据讨论调整",
      questions: [],
      changes: previous.changes.map((item) => ({
        ...item,
        change: {
          ...item.change,
          after: { type: "skill", name: "Vue", selfAssessment: "熟悉，仍属本人自评" },
        },
      })),
    });
  };
  await app.click("讨论");
  await app.key("请注明仍属本人自评");
  await app.key("\r");
  await app.until(() => session().profileReview?.revision === 2);
  expect(session().interaction?.progress.vue?.answer).toBeNull();
  expect(() => store.submitProfileReview(oldPlan, 1)).toThrow("计划版本");
  expect(store.getFact(original.id)).toEqual(original);
  await app.command("plan");
  await app.key("\u001b[D"); // A changed merge preview also needs renewed consent.
  expect(app.lastFrame()).toContain("导入处理");
  await app.key("\r");
  await app.key("\r");
  await app.key("\u0013");
  expect(app.lastFrame()).toContain("待核对 0 项");
  capture(app, "text-summary");
  const db = new DatabaseSync(store.filename);
  try {
    db.exec(
      "CREATE TRIGGER fail BEFORE UPDATE ON sessions BEGIN SELECT RAISE(ABORT, 'acceptance failure'); END",
    );
    await app.click("确认并更新个人资料");
    expect(app.lastFrame()).toContain("整批未提交");
    expect(store.getFact(original.id)).toEqual(original);
    expect(session().profileReview?.submission).toBeNull();
    capture(app, "transaction-failure");
    db.exec("DROP TRIGGER fail");
  } finally {
    db.close();
  }
  const count = requests.length;
  app = await reopen();
  await app.command("plan");
  expect(requests).toHaveLength(count);
  expect(store.getFact(original.id)).toEqual(original);
  await app.click("确认并更新个人资料");
  expect(session().interaction?.status, app.lastFrame()).toBe("completed");
  const committed = store.getFact(original.id)!;
  expect(committed.revision).toBe(original.revision + 1);
  expect(committed.content).toMatchObject({ selfAssessment: "了解\n熟悉，仍属本人自评" });
  expect(committed.sources).toHaveLength(2);
  expect(store.getFact(original.id, original.revision)).toEqual(original);
  capture(app, "text-committed");
  const receipt = session();
  app = await reopen();
  expect(store.submitProfileReview(receipt, 2).outcome).toBe("unchanged");
  expect(store.getFact(original.id)).toEqual(committed);
  expect(store.getProvider()).toEqual(provider);
  expect(requests).toHaveLength(count);
}, 15000);

it("gates two image inputs, sends managed bytes in order and restores sources before confirmation", async () => {
  configure();
  const samples = [
    [
      "中文 图片.png",
      "image/png",
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
    ],
    ["技能 图片.gif", "image/gif", "R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"],
  ] as const;
  for (const [name, , bytes] of samples)
    writeFileSync(join(directory, name), Buffer.from(bytes, "base64"));
  respond = (body, response) => {
    expect(body.messages.at(-1)?.content).toEqual(
      samples.map(([, type, bytes]) => ({
        type: "image_url",
        image_url: { url: `data:${type};base64,${bytes}`, detail: "low" },
      })),
    );
    const refs = z
      .array(z.object({ asset: RevisionRefSchema, source: RevisionRefSchema }))
      .parse(instructionData(body, "图片→识别文本引用："));
    reply(response, {
      kind: "extraction",
      text: "两项模拟候选待核对",
      questions: [],
      transcriptions: refs.map((ref, i) => ({ asset: ref.asset, text: `自评技能${i}` })),
      candidates: refs.map((ref, i) => ({
        id: `skill-${i}`,
        content: { type: "skill", name: `技能${i}`, selfAssessment: "了解" },
        reason: "固定图片样本的模拟转录",
        support: "supported",
        sources: [{ source: ref.source, start: 0, end: 5, quote: `自评技能${i}` }],
      })),
    });
  };
  let app = await screen();
  await app.key(paste(samples.map(([name]) => `"${join(directory, name)}"`).join(" ")));
  for (const [name] of samples) rmSync(join(directory, name));
  await app.key("\r");
  expect(app.lastFrame()).toContain("图片用途");
  expect(requests).toHaveLength(0);
  await app.key("\r");
  await app.key("\u001b[B".repeat(2));
  await app.key("\r");
  await app.until(() => session().extractions.length === 1);
  const batch = session().extractions[0]!;
  expect(store.listFacts()).toEqual([]);
  await app.command("review-extraction");
  for (let i = 0; i < 4; i++) await app.key("\r");
  await app.key("\u0013");
  app = await reopen();
  await app.command("plan");
  expect(store.listFacts()).toEqual([]);
  expect(requests).toHaveLength(1);
  await app.click("确认并更新个人资料");
  expect(store.listFacts()).toHaveLength(2);
  for (const candidate of batch.candidates) {
    const fact = store
      .listFacts()
      .find((fact) => JSON.stringify(fact.content) === JSON.stringify(candidate.content))!;
    expect(fact.sources).toEqual(candidate.sources);
    const source = store.getSource(fact.sources[0]!.source.id)!;
    expect(source.origin.kind).toBe("image-transcription");
    if (source.origin.kind !== "image-transcription") throw new Error("Missing image origin");
    expect(store.readImage(source.origin.asset.id).length).toBeGreaterThan(0);
  }
  capture(app, "images-committed");
}, 10000);

it.each(["authentication", "refusal", "truncated"] as const)(
  "keeps failed inputs and excludes service diagnostics from UI and storage: %s",
  async (failure) => {
    configure();
    respond = (_body, response) => {
      if (failure === "authentication") response.writeHead(401).end(`secret diagnostic ${token}`);
      else {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.end(
          failure === "refusal"
            ? `data: ${JSON.stringify({ choices: [{ index: 0, delta: { refusal: token }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`
            : frame('{"kind":"message","text":"未完成'),
        );
      }
    };
    let app = await screen();
    await app.key("保留这份输入");
    await app.key("\r");
    await app.until(() => session().tasks.at(-1)?.task.state.status === "failed");
    expect(app.lastFrame()).toContain("保留这份输入");
    expect(app.lastFrame()).not.toContain(token);
    expect(JSON.stringify(session())).not.toContain(token);
    expect(session().messages.filter((message) => message.role === "assistant")).toEqual([]);
    expect(store.listFacts()).toEqual([]);
    capture(app, failure);
    app = await reopen();
    await app.key("\u001b[A");
    expect(app.lastFrame()).toContain("保留这份输入");
    expect(requests).toHaveLength(1);
  },
);

it.each(["cancel", "interrupt"] as const)(
  "preserves a partial HTTP stream without replay after %s and database reopen",
  async (mode) => {
    configure();
    let pending: ServerResponse | undefined;
    respond = (_body, response) => {
      pending = response;
      response.writeHead(200, { "Content-Type": "text/event-stream" });
      response.write(frame('{"kind":"message","text":"保留部分输出'));
    };
    let app = await screen();
    await app.key("开始一次请求");
    await app.key("\r");
    await app.until(() => session().tasks.at(-1)?.text === "保留部分输出");
    if (mode === "cancel") await app.key("\u0018");
    app = await reopen();
    pending?.end(frame('，迟到内容"}') + frame(null, "stop") + "data: [DONE]\r\n\r\n");
    await act(async () => {
      await pause();
    });
    expect(session().tasks.at(-1)?.task.state.status).toBe(
      mode === "cancel" ? "cancelled" : "interrupted",
    );
    expect(session().tasks.at(-1)?.text).toBe("保留部分输出");
    expect(session().messages.filter((message) => message.role === "assistant")).toEqual([]);
    expect(requests).toHaveLength(1);
    capture(app, mode);
  },
);
