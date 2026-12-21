import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ProfileEditing, ProfileStore } from "@daijob/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import packageInfo from "../package.json" with { type: "json" };
import { createApp as createServerApp } from "../src/app.ts";
import { resolveDataDir } from "../src/data-dir.ts";

const headers = { host: "127.0.0.1:43123" };
const internalError = { error: { code: "INTERNAL_ERROR", message: "服务暂时无法处理请求" } };
let dataDir: string;
let store: ProfileStore;
let apps: ReturnType<typeof createServerApp>[];

function createApp(options: Parameters<typeof createServerApp>[0]) {
  const app = createServerApp(options);
  apps.push(app);
  return app;
}

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "daijob-server-"));
  store = new ProfileStore(dataDir);
  apps = [];
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  for (const app of apps) app.close();
  store.close();
  rmSync(dataDir, { recursive: true, force: true });
});

describe("资料库生命周期", () => {
  it("首次读取数据时打开资料库，多次请求复用同一个实例", async () => {
    const job = store.createJob("应用开发");
    const createStore = vi.fn((directory: string) => new ProfileStore(directory));
    const app = createApp({ dataDir, createStore });

    expect(createStore).not.toHaveBeenCalled();
    expect((await app.request("/api/health", { headers })).status).toBe(200);
    expect(createStore).not.toHaveBeenCalled();

    const results = await Promise.all([
      app.request("/api/profile", { headers }),
      app.request("/api/jobs", { headers }),
      app.request(`/api/jobs/${job.id}`, { headers }),
    ]);
    expect(results.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(createStore).toHaveBeenCalledExactlyOnceWith(dataDir);
  });

  it("关闭应用后释放资料库，重复关闭也不会重新打开", async () => {
    const createStore = vi.fn((directory: string) => new ProfileStore(directory));
    const app = createApp({ dataDir, createStore });
    expect((await app.request("/api/jobs", { headers })).status).toBe(200);
    const appStore = createStore.mock.results[0]?.value;
    expect(appStore).toBeInstanceOf(ProfileStore);
    expect(appStore?.listJobs()).toEqual([]);

    app.close();
    expect(() => appStore?.listJobs()).toThrow();
    expect(() => app.close()).not.toThrow();
    expect((await app.request("/api/jobs", { headers })).status).toBe(500);
    expect(createStore).toHaveBeenCalledTimes(1);
  });
});

describe("GET /api/health", () => {
  it("即使数据目录不可用，也只返回版本和规范化目录的摘要标识", async () => {
    const app = createApp({ dataDir: store.filename });
    const response = await app.request("/api/health", { headers });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      ok: true,
      version: packageInfo.version,
      dataDirId: createHash("sha256").update(resolve(store.filename)).digest("hex").slice(0, 12),
    });
  });

  it("拒绝写入方法", async () => {
    const response = await createApp({ dataDir }).request("/api/health", {
      method: "POST",
      headers,
    });
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("GET, HEAD");
    expect(await response.json()).toEqual({
      error: { code: "METHOD_NOT_ALLOWED", message: "此接口仅支持读取" },
    });
  });

  it("将构造健康响应时发生的异常包装为统一错误", async () => {
    vi.spyOn(JSON, "stringify").mockImplementationOnce(() => {
      throw new Error("private health failure");
    });
    const response = await createApp({ dataDir }).request("/api/health", { headers });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
  });

  it("将非 Error 类型的异常也包装为统一错误", async () => {
    vi.spyOn(JSON, "stringify").mockImplementationOnce(() => {
      throw { details: "private health failure" };
    });
    const response = await createApp({ dataDir }).request("/api/health", { headers });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
  });
});

describe("GET /api/profile", () => {
  it("原样返回当前已确认且未归档的资料记录", async () => {
    const previous = store.saveManual({ type: "personal", field: "name", value: "旧姓名" });
    const current = store.saveManual(
      { type: "personal", field: "name", value: "档案 A" },
      previous,
    );
    const experience = store.saveManual({ type: "employment", employer: "甲公司", role: "开发" });
    const project = store.saveManual({ type: "project", name: "运营工作台", contribution: "编码" });
    const skill = store.saveManual({ type: "skill", name: "TypeScript", selfAssessment: "熟悉" });
    const archived = store.saveManual({ type: "skill", name: "旧技能", selfAssessment: "熟悉" });
    const editing = new ProfileEditing(store);
    try {
      expect(editing.remove(archived.id)).toBe(true);
    } finally {
      editing.dispose();
    }

    const response = await createApp({ dataDir }).request("/api/profile", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([current, experience, project, skill]);
  });

  it("在没有已确认资料时返回空列表", async () => {
    const response = await createApp({ dataDir }).request("/api/profile", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("拒绝写入方法", async () => {
    const response = await createApp({ dataDir }).request("/api/profile", {
      method: "PUT",
      headers,
    });
    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({
      error: { code: "METHOD_NOT_ALLOWED", message: "此接口仅支持读取" },
    });
  });

  it("将不可用的数据目录包装为统一错误", async () => {
    const response = await createApp({ dataDir: store.filename }).request("/api/profile", {
      headers,
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
  });
});

describe("GET /api/jobs", () => {
  it("原样返回每个岗位的最新修订", async () => {
    const first = store.createJob("甲公司 · 应用开发");
    const second = store.createJob("乙公司 · 后端开发");
    const latest = store.saveJob(first.id, first.revision, { name: "甲公司 · 全栈开发", jd: null });
    const response = await createApp({ dataDir }).request("/api/jobs", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([second, latest]);
  });

  it("在没有岗位时返回空列表", async () => {
    const response = await createApp({ dataDir }).request("/api/jobs", { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("拒绝不支持的写入方法", async () => {
    const response = await createApp({ dataDir }).request("/api/jobs", { method: "PUT", headers });
    expect(response.status).toBe(405);
    expect(await response.json()).toEqual({
      error: { code: "METHOD_NOT_ALLOWED", message: "此接口仅支持读取" },
    });
  });

  it("将不可用的数据目录包装为统一错误", async () => {
    const response = await createApp({ dataDir: store.filename }).request("/api/jobs", { headers });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
  });
});

describe("GET /api/jobs/:id", () => {
  it("原样返回指定岗位的最新修订", async () => {
    const job = store.createJob("应用开发");
    const latest = store.saveJob(job.id, job.revision, { name: "全栈开发", jd: null });
    const response = await createApp({ dataDir }).request(`/api/jobs/${job.id}`, { headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(latest);
  });

  it("拒绝空白岗位编号", async () => {
    const response = await createApp({ dataDir }).request("/api/jobs/%20", { headers });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "INVALID_JOB_ID", message: "岗位编号不能为空" },
    });
  });

  it("对不存在的岗位返回 JOB_NOT_FOUND", async () => {
    const response = await createApp({ dataDir }).request("/api/jobs/missing", { headers });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "JOB_NOT_FOUND", message: "找不到该岗位" },
    });
  });

  it("将不可用的数据目录包装为统一错误", async () => {
    const response = await createApp({ dataDir: store.filename }).request("/api/jobs/missing", {
      headers,
    });
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
  });
});

describe("Host 校验", () => {
  it.each(["localhost:43123", "127.0.0.1:43123"])("接受 %s 且不发送 CORS 响应头", async (host) => {
    const response = await createApp({ dataDir }).request("/api/health", {
      headers: { host, origin: "https://example.test" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
  });

  it.each(["example.test:43123", "localhost", "localhost:65536", "127.0.0.1:9", undefined])(
    "拒绝无效的 Host %s",
    async (host) => {
      const response = await createApp({ dataDir }).request(
        "/api/health",
        host === undefined ? {} : { headers: { host } },
        { port: 43123 },
      );
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        error: { code: "INVALID_HOST", message: "请求的主机不受信任" },
      });
    },
  );
});

describe("静态文件", () => {
  it("返回匹配的文件并为 SPA 路径回退 index.html；API 未命中时返回 JSON", async () => {
    const staticDir = join(dataDir, "web");
    mkdirSync(staticDir);
    writeFileSync(join(staticDir, "index.html"), "<h1>Daijob</h1>");
    writeFileSync(join(staticDir, "app.js"), "export {};");
    const app = createApp({ dataDir, staticDir });

    const asset = await app.request("/app.js", { headers });
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("export {};");
    const page = await app.request("/jobs/current", { headers });
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(await page.text()).toBe("<h1>Daijob</h1>");

    for (const path of ["/api", "/api/missing"]) {
      const response = await app.request(path, { headers });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        error: { code: "NOT_FOUND", message: "找不到请求的资源" },
      });
    }
    const write = await app.request("/jobs/current", { method: "POST", headers });
    expect(write.status).toBe(404);
  });
});

describe("数据目录", () => {
  it("按显式目录、DAIJOB_HOME、DAIJOB_DATA_DIR、CLI 默认路径解析", () => {
    vi.stubEnv("DAIJOB_HOME", "web-data");
    vi.stubEnv("DAIJOB_DATA_DIR", "cli-data");
    expect(resolveDataDir(dataDir)).toBe(dataDir);
    expect(resolveDataDir()).toBe(resolve("web-data"));
    vi.stubEnv("DAIJOB_HOME", undefined);
    expect(resolveDataDir()).toBe(resolve("cli-data"));
    vi.stubEnv("DAIJOB_DATA_DIR", undefined);
    vi.stubEnv(process.platform === "win32" ? "USERPROFILE" : "HOME", dataDir);
    const current = join(dataDir, ".daijob");
    const legacy = join(current, "tui");
    expect(resolveDataDir()).toBe(current);

    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, "profile.sqlite3"), "");
    expect(resolveDataDir()).toBe(legacy);
    writeFileSync(join(current, "profile.sqlite3"), "");
    expect(resolveDataDir()).toBe(current);
  });
});
