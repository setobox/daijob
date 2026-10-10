import type { Model, ModelRequest } from "@daijob/model";
import { access, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createApplicationRuntime } from "../src/bootstrap.js";
import { loadLlmConfig, type LlmConfig } from "../src/config.js";
import { createProfileService } from "../src/profiles/index.js";
import { profileSectionNames } from "../src/profiles/types.js";
import { LocalDataStore } from "../src/storage/index.js";

async function withDataRoot(run: (dataRootPath: string) => Promise<void>) {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-lazy-runtime-"));
  try {
    await run(join(temporaryPath, ".daijob"));
  } finally {
    await rm(temporaryPath, { recursive: true, force: true });
  }
}

test.each([
  { environment: {}, message: "未设置 DAIJOB_MODEL" },
  { environment: { DAIJOB_MODEL: "test", DAIJOB_BASE_URL: "invalid" }, message: "DAIJOB_BASE_URL" },
])(
  "defers invalid configuration until a conversation needs the model: $message",
  async ({ environment }) => {
    await withDataRoot(async (dataRootPath) => {
      let configurationReads = 0;
      const options = {
        dataRootPath,
        loadConfig() {
          configurationReads += 1;
          return loadLlmConfig(environment);
        },
      };
      const runtime = await createApplicationRuntime(undefined, options);
      expect(runtime.initialSessions).toEqual([]);
      await expect(access(join(dataRootPath, "manifest.json"))).resolves.toBeUndefined();
      for (const command of ["/help", "/list"]) {
        expect(
          await runtime.executeSlashCommand({ command, sessionId: runtime.initialSessionId }),
        ).toMatchObject({ status: "completed" });
      }
      const sessionId = (await runtime.createConversation!()).id;
      const conversation = runtime.getConversation(sessionId);
      expect(configurationReads).toBe(0);
      const events = [];
      for await (const event of conversation.run("你好")) {
        events.push(event);
      }
      expect(configurationReads).toBe(1);
      expect(events).toContainEqual({
        type: "error",
        error: expect.objectContaining({ message: expect.stringContaining("/provider") }),
      });
      expect(
        await runtime.executeSlashCommand({
          command: "/list",
          sessionId: runtime.initialSessionId,
        }),
      ).toMatchObject({ status: "completed" });
      const restarted = await createApplicationRuntime(undefined, options);
      expect(restarted.initialSessionId).toBe(sessionId);
      expect(configurationReads).toBe(1);
    });
  },
);

test("does not cache a failed configuration and preserves configured streaming", async () => {
  await withDataRoot(async (dataRootPath) => {
    const environment: NodeJS.ProcessEnv = {};
    const configurations: LlmConfig[] = [];
    const requests: ModelRequest[] = [];
    const fakeModel: Model = {
      supportsToolCalling: true,
      stream(request) {
        requests.push(request);
        return {
          textStream: (async function* () {
            yield "你好，已收到。";
          })(),
          text: Promise.resolve("你好，已收到。"),
        };
      },
    };
    const runtime = await createApplicationRuntime(undefined, {
      dataRootPath,
      loadConfig: () => loadLlmConfig(environment),
      modelFactory(config) {
        configurations.push(config);
        return fakeModel;
      },
    });
    const sessionId = (await runtime.createConversation!()).id;
    const conversation = runtime.getConversation(sessionId);
    const errors = [];
    for await (const event of conversation.run("你好")) {
      errors.push(event);
    }
    expect(errors.some((event) => event.type === "error")).toBe(true);
    expect(configurations).toHaveLength(0);
    expect(requests).toHaveLength(0);

    environment.DAIJOB_MODEL = "fake-model";
    environment.DAIJOB_BASE_URL = "http://localhost:11434/v1";
    for (const input of ["你好", "继续聊聊"]) {
      const events = [];
      for await (const event of conversation.run(input)) {
        events.push(event);
      }
      expect(events).toContainEqual({ type: "message.completed", text: "你好，已收到。" });
    }
    expect(configurations).toEqual([
      { modelId: "fake-model", baseURL: "http://localhost:11434/v1" },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.messages).toContainEqual({ role: "assistant", content: "你好，已收到。" });
  });
});

test("defers Profile, Job, and resume model checks while keeping local refresh usable", async () => {
  await withDataRoot(async (dataRootPath) => {
    let configurationReads = 0;
    const runtime = await createApplicationRuntime(undefined, {
      dataRootPath,
      loadConfig() {
        configurationReads += 1;
        return loadLlmConfig({});
      },
      resumeDocumentExtractor: {
        async extract(path) {
          return { path, format: "md", text: "测试简历" };
        },
      },
      readProfileTemplate: async () => "# 测试模板",
    });
    const store = new LocalDataStore(dataRootPath);
    const profiles = createProfileService(store, { manifest: await store.readManifest() });
    const created = await profiles.create({
      name: "测试用户",
      targetRole: "工程师",
      markdown: `# 测试用户\n\n${profileSectionNames.map((section) => `## ${section}\n待补充`).join("\n\n")}`,
    });
    expect(
      await runtime.executeSlashCommand({
        command: `/refresh ${created.profile.id}`,
        sessionId: runtime.initialSessionId,
      }),
    ).toMatchObject({ status: "completed" });
    expect(configurationReads).toBe(0);

    for (const request of [
      { toolId: "profile.add", input: { resumePath: "resume.md" } },
      {
        toolId: "job.create",
        input: { profileId: created.profile.id, jd: "测试公司招聘工程师", sourceMode: "text" },
      },
      { toolId: "resume.generate", input: { profileId: created.profile.id, mode: "general" } },
    ]) {
      const result = await runtime.executeCommand({
        ...request,
        entryPoint: "shell",
        sessionId: runtime.initialSessionId,
      });
      expect(result).toMatchObject({
        status: "failed",
        message: expect.stringContaining("/provider"),
      });
    }
    expect(configurationReads).toBe(3);
    expect(await readdir(join(dataRootPath, "jobs"))).toEqual([]);
    expect(await readdir(join(dataRootPath, "resumes"))).toEqual([]);
    expect(await profiles.list()).toHaveLength(1);
    expect(
      await runtime.executeSlashCommand({ command: "/help", sessionId: runtime.initialSessionId }),
    ).toMatchObject({ status: "completed" });
    expect(configurationReads).toBe(3);
  });
});
