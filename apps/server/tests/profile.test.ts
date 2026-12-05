import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProfileStore } from "@daijob/core";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";
import { createApp } from "../src/app.ts";

let home: string;
let store: ProfileStore;
let app: ReturnType<typeof createApp>;
const draft = {
  type: "employment",
  fields: { employer: "所属单位", role: "岗位名称" },
  items: {},
};
const path = "/api/profile/facts";

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "daijob-facts-"));
  store = new ProfileStore(home);
  app = createApp({ dataDir: home });
});
afterEach(() => {
  app.close();
  store.close();
  rmSync(home, { recursive: true, force: true });
});

function request(url: string, method = "GET", body?: unknown) {
  return app.request(url, {
    method,
    headers: { host: "127.0.0.1:43123", "Content-Type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
}

async function errorCode(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  expect(await response.json()).toMatchObject({ error: { code } });
}

it("保留资料列表格式，并按需提供由 core 字段定义驱动的编辑结构", async () => {
  const fact = store.saveManual({
    type: "employment",
    employer: "所属单位",
    role: "应用",
    description: "迁移模块",
  });
  expect(await (await request("/api/profile")).json()).toEqual([fact]);
  const editor = await request("/api/profile?view=editor");
  expect(editor.status).toBe(200);
  expect(await editor.json()).toMatchObject({
    entries: [
      {
        fact,
        draft: {
          fields: { employer: "所属单位" },
          items: {
            responsibilities: [{ text: "迁移模块" }],
          },
        },
      },
    ],
    personalFields: expect.arrayContaining([expect.objectContaining({ value: "targetRole" })]),
  });
  await errorCode(await request("/api/profile?view=unknown"), 400, "INVALID_PROFILE_REQUEST");
});

it("用资料索引搜索当前有效事实，并返回匹配别名", async () => {
  const active = store.saveManual({
    type: "skill",
    name: "TypeScript",
    selfAssessment: "独立应用",
  });
  const archived = store.saveManual({ type: "skill", name: "TS", selfAssessment: "有经验" });
  store.applyProfileChange({
    ...archived,
    expectedRevision: archived.revision,
    status: "archived",
  });
  const result = await request("/api/profile/search?q=ts");
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    entries: [{ fact: active }],
    total: 1,
    terms: ["typescript", "ts"],
  });
  expect(await (await request("/api/profile/search?q=没有这个技能")).json()).toMatchObject({
    entries: [],
    total: 0,
  });
  await errorCode(
    await request("/api/profile/search?q=ts&offset=-1"),
    400,
    "INVALID_PROFILE_REQUEST",
  );
});

it("读取指定事实及其历史修订，拒绝无效修订参数并报告不存在", async () => {
  const original = store.saveManual({ type: "personal", field: "name", value: "档案 B" });
  const updated = store.saveManual({ ...original.content, value: "沈行舟" }, original);
  const url = `${path}/${original.id}`;
  expect(await (await request(url)).json()).toMatchObject({ fact: updated });
  expect(await (await request(`${url}?revision=1`)).json()).toMatchObject({ fact: original });
  await errorCode(await request(`${url}?revision=0`), 400, "INVALID_PROFILE_REQUEST");
  await errorCode(await request(`${url}?revision=3`), 404, "FACT_NOT_FOUND");
});

it("读取完整来源及引用范围，检查参数完整性和引用匹配", async () => {
  const text = "档案\n从事应用开发\n教育经历";
  const source = store.saveSource({
    id: "source",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text,
  });
  const quote = "从事应用开发";
  const start = text.indexOf(quote);
  store.applyProfileChange({
    id: "fact",
    expectedRevision: null,
    status: "active",
    content: { type: "skill", name: "应用", selfAssessment: "熟练" },
    sources: [{ source: { id: "source", revision: 1 }, start, end: start + quote.length, quote }],
  });
  const url = "/api/sources/source?factId=fact&factRevision=1&citation=0";
  const result = await request(url);
  expect(result.status).toBe(200);
  expect(result.headers.get("cache-control")).toBe("no-store");
  expect(await result.json()).toEqual({
    source,
    recordedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    location: { start, end: start + quote.length, quote },
  });
  expect(await (await request("/api/sources/source")).json()).toMatchObject({ source });
  await errorCode(await request("/api/sources/source?citation=0"), 400, "INVALID_PROFILE_REQUEST");
  await errorCode(await request(`${url}&revision=2`), 404, "SOURCE_NOT_FOUND");
  await errorCode(await request("/api/sources/missing"), 404, "SOURCE_NOT_FOUND");
});

it("新建事实需要空修订，重复提交同一标识不会生成第二条事实", async () => {
  const body = { id: "job", expectedRevision: null, draft };
  const response = await request(path, "POST", body);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject({
    fact: { id: "job", revision: 1, status: "active" },
    draft,
  });
  await errorCode(
    await request(path, "POST", { ...body, expectedRevision: 1 }),
    400,
    "INVALID_PROFILE_REQUEST",
  );
  await errorCode(
    await request(path, "POST", { ...body, id: "incomplete", draft: { ...draft, fields: {} } }),
    400,
    "INVALID_PROFILE_REQUEST",
  );
  await errorCode(
    await app.request(path, {
      method: "POST",
      headers: { host: "127.0.0.1:43123", "Content-Type": "text/plain" },
      body: JSON.stringify(body),
    }),
    400,
    "INVALID_PROFILE_REQUEST",
  );
  await errorCode(await request(path, "POST", body), 409, "REVISION_CONFLICT");
  expect(store.listFacts()).toHaveLength(1);
});

it("编辑追加修订并保留导入证据，拒绝无效字段、陈旧和不存在的修订", async () => {
  store.saveSource({
    id: "source",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text: "应用",
  });
  const citation = { source: { id: "source", revision: 1 }, start: 0, end: 2, quote: "应用" };
  const original = store.applyProfileChange({
    id: "job",
    expectedRevision: null,
    status: "active",
    content: { type: "employment", employer: "所属单位", role: "应用" },
    sources: [citation],
  });
  const body = { expectedRevision: 1, draft };
  const url = `${path}/job`;
  await errorCode(
    await request(url, "PATCH", { ...body, draft: { ...draft, fields: { invented: "?" } } }),
    400,
    "INVALID_PROFILE_REQUEST",
  );
  await errorCode(await request(`${path}/missing`, "PATCH", body), 404, "FACT_NOT_FOUND");
  const writes = await Promise.all([request(url, "PATCH", body), request(url, "PATCH", body)]);
  const [success, conflict] = writes.toSorted((a, b) => a.status - b.status);
  expect(success?.status).toBe(200);
  expect(await success?.json()).toMatchObject({
    fact: {
      revision: 2,
      content: { role: "岗位名称" },
      sources: [
        citation,
        expect.objectContaining({ quote: expect.stringContaining("岗位名称") }),
      ],
    },
  });
  expect(conflict?.status).toBe(409);
  expect(await conflict?.json()).toMatchObject({ error: { code: "REVISION_CONFLICT" } });
  expect(store.getFact("job", 1)).toEqual(original);
});

it("归档需要当前修订，且隐藏事实但保留内容和来源", async () => {
  const original = store.saveManual({ type: "personal", field: "name", value: "档案 B" });
  const url = `${path}/${original.id}/archive`;
  await errorCode(await request(url, "POST", {}), 400, "INVALID_PROFILE_REQUEST");
  await errorCode(
    await request(`${path}/missing/archive`, "POST", { expectedRevision: 1 }),
    404,
    "FACT_NOT_FOUND",
  );
  const response = await request(url, "POST", { expectedRevision: 1 });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    fact: { ...original, revision: 2, status: "archived" },
  });
  expect(await (await request("/api/profile")).json()).toEqual([]);
  await errorCode(await request(url, "POST", { expectedRevision: 1 }), 409, "REVISION_CONFLICT");
});

it("恢复旧修订时追加新修订并还原状态和证据，重做也使用同一接口", async () => {
  const original = store.saveManual({ type: "personal", field: "name", value: "档案 B" });
  const archived = store.applyProfileChange({
    ...original,
    expectedRevision: 1,
    status: "archived",
  });
  const url = `${path}/${original.id}/undo`;
  await errorCode(
    await request(url, "POST", { expectedRevision: 2, targetRevision: 2 }),
    400,
    "INVALID_PROFILE_REQUEST",
  );
  await errorCode(
    await request(`${path}/missing/undo`, "POST", { expectedRevision: 2, targetRevision: 1 }),
    404,
    "FACT_NOT_FOUND",
  );
  const undo = await request(url, "POST", { expectedRevision: 2, targetRevision: 1 });
  expect(undo.status).toBe(200);
  expect(await undo.json()).toMatchObject({ fact: { ...original, revision: 3 } });
  await errorCode(
    await request(url, "POST", { expectedRevision: 2, targetRevision: 1 }),
    409,
    "REVISION_CONFLICT",
  );
  const redo = await request(url, "POST", { expectedRevision: 3, targetRevision: 2 });
  expect(await redo.json()).toMatchObject({ fact: { ...archived, revision: 4 } });
});
