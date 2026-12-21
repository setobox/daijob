import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { ExtractionIntentSchema, ProfileStore, type ProviderStream } from "@daijob/core";
import {
  ImportProgressSchema,
  ImportReviewViewSchema,
  ImportStartedSchema,
  importFileLimit,
} from "@daijob/core/schema";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { resumePdf, testProvider } from "../../web/e2e/import-fixture.ts";
import { createApp } from "../src/app.ts";
import { resumeDocx } from "./import-document-fixture.ts";

let home: string;
let store: ProfileStore;
let app: ReturnType<typeof createApp>;
const host = "127.0.0.1:43123";
const route = "/api/imports";
const evidence = "Vue: built internal tools.";
const fake: ProviderStream = async function* (request) {
  const source = request.messages[0]?.inputs[0];
  if (!source) throw new Error("来源未传入模型");
  yield { type: "delta", text: "{" };
  yield {
    type: "result",
    result: {
      kind: "extraction",
      text: "识别完成",
      transcriptions: [],
      questions: [],
      candidates: [
        {
          id: "vue",
          content: { type: "skill", name: "Vue", selfAssessment: "构建内部工具" },
          support: "supported",
          reason: "来自技能描述",
          sources: [
            {
              source: { id: source.id, revision: source.revision },
              start: 0,
              end: evidence.length,
              quote: evidence,
            },
          ],
        },
        {
          id: "project",
          content: { type: "project", name: "Internal Tools", contribution: "构建内部工具" },
          support: "supported",
          reason: "来自经历描述",
          sources: [
            {
              source: { id: source.id, revision: source.revision },
              start: 0,
              end: evidence.length,
              quote: evidence,
            },
          ],
        },
      ],
    },
  };
};

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "daijob-import-"));
  store = new ProfileStore(home);
  app = createApp({ dataDir: home, providerStream: fake });
});
afterEach(() => {
  app.close();
  store.close();
  rmSync(home, { recursive: true, force: true });
});

function request(path: string, method = "GET", body?: object) {
  return app.request(path, {
    method,
    headers: {
      host,
      ...(body !== undefined &&
        !(body instanceof FormData) && { "Content-Type": "application/json" }),
    },
    ...(body !== undefined && { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
}
async function begin(body: object) {
  const response = await request(route, "POST", body);
  expect(response.status).toBe(202);
  return `${route}/${ImportStartedSchema.parse(await response.json()).importId}`;
}
function upload(name: string, data: Uint8Array<ArrayBuffer> | string) {
  const form = new FormData();
  form.append("files", new File([data], name));
  return form;
}
async function progress(path: string) {
  const response = await request(`${path}/events`);
  expect(response.headers.get("content-type")).toContain("text/event-stream");
  return (await response.text())
    .trim()
    .split("\n\n")
    .map((event) => ImportProgressSchema.parse(JSON.parse(event.replace(/^data: /, ""))))
    .map(withoutTimings);
}
// Stage durations depend on the machine; assert their shape, then compare the rest exactly.
function withoutTimings<T extends object>(event: T): Omit<T, "elapsedMs"> {
  if (!("elapsedMs" in event)) return event;
  const { elapsedMs, ...rest } = event;
  expect(Object.values(elapsedMs ?? {}).every((ms) => typeof ms === "number" && ms >= 0)).toBe(
    true,
  );
  return rest;
}
async function view(path: string) {
  return ImportReviewViewSchema.parse(await (await request(path)).json());
}
async function code(response: Response, status: number, error: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code: error } });
}

it("抽取 PDF，复用 Core 合并和一次性提交，保留双方引用与 PDF 原件", async () => {
  const old = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "已有实践" });
  store.saveProvider(testProvider);
  const pdf = resumePdf([evidence]);
  const path = await begin(upload("旧简历.pdf", new Uint8Array(pdf)));
  expect(await progress(path)).toEqual([
    { status: "running", stage: "parse", detail: "正在解析第 1 / 1 个文件" },
    { status: "running", stage: "recognize", detail: "正在识别 1 份原文" },
    { status: "running", stage: "generate" },
    { status: "running", stage: "deduplicate" },
    { status: "ready", count: 2 },
  ]);
  const draft = await view(path);
  expect(draft.suggestions[0]?.duplicates[0]?.id).toBe(old.id);
  expect(store.listFacts()).toHaveLength(1);
  expect(draft.documents[0]?.text).toBe(evidence);
  const original = await request(`/api/sources/${draft.documents[0]?.id}/original`);
  expect(Buffer.from(await original.arrayBuffer()).equals(pdf)).toBe(true);
  expect(original.headers.get("content-disposition")).toContain("attachment");
  await code(
    await request(`${path}/submit`, "POST", {
      revision: draft.revision,
      decisions: [{ id: "vue", action: "accept", mergeId: old.id }],
      acknowledged: false,
    }),
    409,
    "IMPORT_CONFLICT",
  );
  const submit = {
    revision: draft.revision,
    acknowledged: false,
    decisions: [
      { id: "vue", action: "accept", mergeId: old.id },
      { id: "project", action: "reject" },
    ],
  };
  const submitted = await request(`${path}/submit`, "POST", submit);
  expect(submitted.status).toBe(200);
  expect(await submitted.json()).toEqual({ factIds: [old.id] });
  expect(await (await request(`${path}/submit`, "POST", submit)).json()).toEqual({
    factIds: [old.id],
  });
  const facts = store.listFacts();
  expect(facts).toHaveLength(1);
  expect(facts[0]?.content).toMatchObject({ selfAssessment: "已有实践\n构建内部工具" });
  expect(facts[0]?.revision).toBe(2);
  expect(facts[0]?.sources).toHaveLength(old.sources.length + 1);
  app.close();
  app = createApp({ dataDir: home });
  expect((await view(path)).submitted).toBe(true);
});

it("取消在途识别，保留原文且不会写入迟到的提案", async () => {
  const stopped = vi.fn();
  const delayed: ProviderStream = async function* (request, signal) {
    signal.addEventListener("abort", stopped, { once: true });
    await setTimeout(10_000, undefined, { signal });
    yield* fake(request, signal);
  };
  app.close();
  app = createApp({ dataDir: home, providerStream: delayed });
  store.saveProvider(testProvider);
  const path = await begin({ text: evidence });
  await vi.waitFor(async () =>
    expect(withoutTimings((await view(path)).progress)).toEqual({
      status: "running",
      stage: "recognize",
      detail: "正在识别 1 份原文",
    }),
  );
  expect(await (await request(`${path}/cancel`, "POST")).json()).toEqual({ status: "cancelled" });
  expect(await progress(path)).toEqual([{ status: "cancelled" }]);
  expect(stopped).toHaveBeenCalledOnce();
  expect((await view(path)).documents[0]?.text).toBe(evidence);
  expect((await view(path)).suggestions).toEqual([]);
  expect(store.listFacts()).toEqual([]);
});

it("无模型仍保存原文，可手动录入、编辑后确认并追溯到原文", async () => {
  const path = await begin({ text: evidence });
  expect((await progress(path)).at(-1)).toMatchObject({
    status: "failed",
    error: { code: "PROVIDER_REQUIRED" },
  });
  const pending = await view(path);
  const manual = await request(`${path}/manual`, "POST", {
    sourceId: pending.documents[0]?.id,
    revision: null,
    draft: {
      type: "employment",
      fields: { employer: "Organization", role: "Developer" },
      items: {},
    },
  });
  expect(manual.status).toBe(200);
  const review = ImportReviewViewSchema.parse(await manual.json());
  expect(store.listFacts()).toEqual([]);
  const saved = await request(`${path}/submit`, "POST", {
    revision: review.revision,
    acknowledged: false,
    decisions: [
      {
        id: review.suggestions[0]?.id,
        action: "accept",
        draft: {
          type: "employment",
          fields: { employer: "Organization", role: "Role B" },
          items: {},
        },
      },
    ],
  });
  expect(saved.status).toBe(200);
  expect(store.listFacts()[0]).toMatchObject({
    content: { employer: "Organization", role: "Role B" },
    sources: [{ quote: evidence }],
  });
});

it("扫描型 PDF 返回 PDF_NO_TEXT 并保留原件", async () => {
  const path = await begin(upload("扫描版.pdf", new Uint8Array(resumePdf())));
  expect((await progress(path)).at(-1)).toMatchObject({
    status: "failed",
    error: { code: "PDF_NO_TEXT", message: expect.stringContaining("截成图片") },
  });
  const result = await view(path);
  expect(result.documents[0]).toMatchObject({ name: "扫描版.pdf", text: "" });
  expect((await request(`/api/sources/${result.documents[0]?.id}/original`)).status).toBe(200);
});

it("拒绝超限文件、不支持的扩展名和与扩展名不匹配的内容", async () => {
  await code(
    await request(route, "POST", upload("过大.txt", new Uint8Array(importFileLimit + 1))),
    413,
    "IMPORT_TOO_LARGE",
  );
  await code(await request(route, "POST", upload("旧简历.exe", "123")), 415, "IMPORT_FILE_TYPE");
  const path = await begin(upload("伪装.pdf", "不是 PDF"));
  expect((await progress(path)).at(-1)).toMatchObject({
    status: "failed",
    error: { code: "IMPORT_FILE_TYPE" },
  });
  expect(store.listFacts()).toEqual([]);
});

it("拒绝跨站表单、无效批次和未登记的原件", async () => {
  await code(
    await app.request(route, {
      method: "POST",
      headers: { host, origin: "https://example.test" },
      body: upload("旧简历.txt", evidence),
    }),
    403,
    "INVALID_HOST",
  );
  await code(await request(route, "POST", { text: "  " }), 400, "INVALID_IMPORT_REQUEST");
  await code(await request(`${route}/bad/events`), 400, "INVALID_IMPORT_REQUEST");
  await code(await request("/api/sources/absent/original"), 404, "SOURCE_NOT_FOUND");
});

it("可保存本地模型配置并用同一批原文重新识别", async () => {
  const path = await begin({ text: evidence });
  await progress(path);
  const config = "/api/settings/provider";
  expect(await (await request(config)).json()).toBeNull();
  const body = {
    expectedRevision: null,
    supportsImages: true,
    endpoint: testProvider.endpoint,
    model: testProvider.model,
    credential: testProvider.credential,
  };
  expect((await request(config, "PUT", body)).status).toBe(200);
  expect(await (await request(config)).json()).toMatchObject({
    model: testProvider.model,
    revision: 1,
    supportsImages: true,
  });
  await code(await request(config, "PUT", { ...body, model: "" }), 400, "INVALID_PROVIDER_REQUEST");
  await code(await request(config, "PUT", body), 409, "REVISION_CONFLICT");
  expect((await request(`${path}/retry`, "POST")).status).toBe(202);
  expect((await progress(path)).at(-1)).toEqual({ status: "ready", count: 2 });
});

it("批量解析 Word 和 UTF-8 Markdown，按原顺序保存并下载原件", async () => {
  const docx = resumeDocx("维护团队协作工具");
  const form = upload("职业经历.docx", new Uint8Array(docx));
  form.append("files", new File(["# Skills\nVue"], "技能.md"));
  const path = await begin(form);
  expect((await progress(path)).at(-1)).toMatchObject({ error: { code: "PROVIDER_REQUIRED" } });
  const review = await view(path);
  expect(review.documents.map(({ name, text }) => [name, text])).toEqual([
    ["职业经历.docx", "维护团队协作工具"],
    ["技能.md", "# Skills\nVue"],
  ]);
  const download = await request(`/api/sources/${review.documents[0]?.id}/original`);
  expect(Buffer.from(await download.arrayBuffer()).equals(docx)).toBe(true);
});

it("截图使用托管图片来源，模型识图能力不足时可用本地原件重试", async () => {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aMZ8AAAAASUVORK5CYII=",
    "base64",
  );
  const imageProvider: ProviderStream = async function* (modelRequest) {
    const raw = modelRequest.instruction?.split("图片→识别文本引用：").at(-1)?.split("\n")[0];
    const [refs] = ExtractionIntentSchema.shape.transcriptions.parse(JSON.parse(raw ?? "[]"));
    if (!refs) throw new Error("缺少截图来源");
    expect(modelRequest.messages[0]?.content).toContainEqual({ kind: "image", asset: refs.asset });
    yield {
      type: "result",
      result: {
        kind: "extraction",
        text: "截图识别",
        questions: [],
        transcriptions: [{ asset: refs.asset, text: evidence }],
        candidates: [
          {
            id: "vue",
            content: { type: "skill", name: "Vue", selfAssessment: "构建内部工具" },
            support: "supported",
            reason: "截图技能描述",
            sources: [{ source: refs.source, quote: evidence, start: 0, end: evidence.length }],
          },
        ],
      },
    };
  };
  app.close();
  app = createApp({ dataDir: home, providerStream: imageProvider });
  store.saveProvider({
    ...testProvider,
    capabilities: { ...testProvider.capabilities, imageInput: "unsupported" },
  });
  const path = await begin(upload("工作经历.png", new Uint8Array(png)));
  expect((await progress(path)).at(-1)).toMatchObject({ error: { code: "VISION_REQUIRED" } });
  const initial = await view(path);
  expect(initial.documents[0]).toMatchObject({ attachment: "image", text: "" });
  store.saveProvider(testProvider, 1);
  expect((await request(`${path}/retry`, "POST")).status).toBe(202);
  expect((await progress(path)).at(-1)).toEqual({ status: "ready", count: 1 });
  const result = await view(path);
  const source = result.documents[0];
  expect(source).toMatchObject({ name: "工作经历.png", attachment: "image", text: evidence });
  expect(source?.id).toBe(result.suggestions[0]?.citations[0]?.source.id);
  const download = await request(`/api/sources/${source?.id}/original`);
  expect(download.headers.get("content-type")).toBe("image/png");
  expect(Buffer.from(await download.arrayBuffer()).equals(png)).toBe(true);
});

it("已有事实在核对期间变化时阻止旧提案提交，可刷新重复建议继续核对", async () => {
  store.saveProvider(testProvider);
  const path = await begin({ text: evidence });
  await progress(path);
  const review = await view(path);
  const duplicate = store.saveManual({ type: "skill", name: "Vue", selfAssessment: "已有条目" });
  await code(
    await request(`${path}/submit`, "POST", {
      revision: review.revision,
      acknowledged: false,
      decisions: [
        { id: "vue", action: "accept" },
        { id: "project", action: "reject" },
      ],
    }),
    409,
    "IMPORT_CONFLICT",
  );
  expect(store.listFacts()).toHaveLength(1);
  const refreshed = ImportReviewViewSchema.parse(
    await (await request(`${path}/refresh`, "POST")).json(),
  );
  expect(refreshed.revision).toBe(2);
  expect(refreshed.suggestions[0]?.duplicates[0]?.id).toBe(duplicate.id);
});
