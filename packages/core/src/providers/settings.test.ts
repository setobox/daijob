import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { ProviderCapabilitiesSchema } from "./contracts.ts";
import {
  ConnectionCheck,
  ProviderConfigSchema,
  contextFacts,
  credentialStatus,
  imageRequestStatus,
  type CheckState,
  type CheckResult,
} from "./settings.ts";

const fields = {
  type: "openai-compatible",
  endpoint: "https://api.example.test/v1",
  model: "example-model",
  credential: { kind: "env", name: "DAIJOB_TEST_KEY" },
  sendingScope: "profile-without-contacts",
  capabilities: {
    streaming: "unknown",
    structuredOutput: "unknown",
    cancellation: "unknown",
    imageInput: "unknown",
  },
};
const config = ProviderConfigSchema.parse({ ...fields, id: "primary", revision: 1 });
const paths: string[] = [];
const stores: ProfileStore[] = [];
function fixture() {
  const path = mkdtempSync(join(tmpdir(), "daijob-provider-"));
  paths.push(path);
  const store = new ProfileStore(path);
  stores.push(store);
  return { path, store };
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});
it("saves, corrects and reopens versioned configuration using credential references only", () => {
  const { path, store } = fixture();
  const saved = store.saveProvider(fields);
  const next = store.saveProvider(
    {
      ...fields,
      endpoint: "http://localhost:8080/v1",
      model: "corrected",
      capabilities: { ...fields.capabilities, imageInput: "supported" },
    },
    saved.revision,
  );
  const reopened = new ProfileStore(path);
  stores.push(reopened);
  expect(reopened.getProvider()).toEqual(next);
  expect(reopened.getProvider(1)).toEqual(saved);
  expect(credentialStatus(config, { DAIJOB_TEST_KEY: "sk-proj-secret-key-never-saved" })).toContain(
    "已设置",
  );
  expect(readFileSync(store.filename).includes(Buffer.from("sk-proj-secret-key-never-saved"))).toBe(
    false,
  );
  expect(() => store.saveProvider(fields, 1)).toThrow("已变更");
});
it.each([
  { credential: { kind: "env", name: "sk-proj-raw-key" } },
  { endpoint: "https://user:password@example.test/v1" },
  { endpoint: "https://example.test/v1?key=secret" },
  { endpoint: "file:///tmp/service" },
  { endpoint: "" },
  { endpoint: "not a URL" },
  { model: "sk-proj-raw-key" },
  { apiKey: "plaintext" },
])("rejects unsafe or invalid configuration without persisting it: %j", (change) => {
  const { store } = fixture();
  expect(() => store.saveProvider({ ...fields, ...change })).toThrow();
  expect(store.getProvider()).toBeUndefined();
});
it("uses unknown for old capabilities; unknown and unsupported block image requests independently from text checks", async () => {
  const { imageInput: _image, ...old } = fields.capabilities;
  expect(ProviderCapabilitiesSchema.parse(old).imageInput).toBe("unknown");
  expect(imageRequestStatus(config)).toContain("未知");
  expect(
    imageRequestStatus({
      ...config,
      capabilities: { ...config.capabilities, imageInput: "unsupported" },
    }),
  ).toContain("不支持");
  expect(
    imageRequestStatus({
      ...config,
      capabilities: { ...config.capabilities, imageInput: "supported" },
    }),
  ).toBeNull();
  await new ConnectionCheck(
    () => {},
    async () => ({ ok: true }),
  ).start(config);
  expect(config.capabilities.imageInput).toBe("unknown");
});
it("defaults context to exclude contact facts, archives and source text, and supports conversation-only scope", () => {
  const { store } = fixture();
  const facts = [
    store.saveManual({ type: "personal", field: "phone", value: "123" }),
    store.saveManual({ type: "personal", field: "email", value: "user@example.test" }),
    store.saveManual({ type: "skill", name: "SQLite", selfAssessment: "熟悉" }),
  ];
  const selected = contextFacts(config, facts);
  expect(selected).toHaveLength(1);
  expect(selected[0]).not.toHaveProperty("sources");
  expect(contextFacts({ ...config, sendingScope: "conversation" }, facts)).toEqual([]);
});
it("has truthful unavailable, success and sanitized failure states without an automatic request on construction", async () => {
  const states: CheckState[] = [];
  const unavailable = new ConnectionCheck((state) => states.push(state));
  expect(states).toEqual([]);
  await unavailable.start(config);
  expect(states.at(-1)?.status).toBe("unavailable");
  await new ConnectionCheck(
    (state) => states.push(state),
    async () => ({ ok: true }),
  ).start(config);
  expect(states.slice(-2).map((state) => state.status)).toEqual(["checking", "succeeded"]);
  await new ConnectionCheck(
    (state) => states.push(state),
    async () => {
      throw new Error("Authorization: Bearer sk-proj-do-not-log");
    },
  ).start(config);
  expect(states.at(-1)?.status).toBe("failed");
  expect(JSON.stringify(states)).not.toContain("sk-proj");
  await new ConnectionCheck(
    (state) => states.push(state),
    async () => ({ ok: false, code: "authentication" }),
  ).start(config);
  expect(states.at(-1)?.message).toContain("鉴权失败");
});
it("cancels underlying work and isolates late results and replacement checks", async () => {
  const states: CheckState[] = [];
  const pending: ((value: CheckResult) => void)[] = [];
  const signals: AbortSignal[] = [];
  const checker = new ConnectionCheck(
    (state) => states.push(state),
    (_config, signal) => {
      signals.push(signal);
      return new Promise((resolve) => pending.push(resolve));
    },
  );
  const first = checker.start(config);
  checker.cancel();
  expect(signals[0]?.aborted).toBe(true);
  expect(states.at(-1)?.status).toBe("cancelled");
  const second = checker.start(config);
  pending[0]!({ ok: true });
  await first;
  expect(states.at(-1)?.status).toBe("checking");
  pending[1]!({ ok: false, code: "rate-limit" });
  await second;
  expect(states.at(-1)?.message).toContain("限流");
  const third = checker.start(config);
  const fourth = checker.start(config);
  expect(signals[2]?.aborted).toBe(true);
  pending[2]!({ ok: true });
  await third;
  expect(states.at(-1)?.status).toBe("checking");
  pending[3]!({ ok: true });
  await fourth;
  expect(states.at(-1)?.status).toBe("succeeded");
});
it("migrates schema 3 and missing image capability to unknown; a conflicting schema change rolls back original bytes", () => {
  for (const fail of [false, true]) {
    const { path, store } = fixture();
    const saved = store.saveProvider(fields);
    const db = new DatabaseSync(store.filename);
    db.exec(
      "DROP TABLE provider_revisions; DROP TABLE profile_drafts; DROP TABLE job_revisions; PRAGMA user_version = 3",
    );
    if (fail) db.exec("CREATE TABLE provider_revisions (invalid TEXT)");
    db.close();
    const before = readFileSync(store.filename);
    if (fail) {
      expect(() => new ProfileStore(path)).toThrow("初始化失败");
      expect(readFileSync(store.filename)).toEqual(before);
    } else {
      const reopened = new ProfileStore(path);
      stores.push(reopened);
      const { imageInput: _image, ...legacy } = saved.capabilities;
      reopened.saveProvider({ ...fields, capabilities: legacy });
      expect(reopened.getProvider()?.capabilities.imageInput).toBe("unknown");
    }
  }
});
