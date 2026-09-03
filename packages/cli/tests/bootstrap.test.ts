import { access, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createApplicationRuntime } from "../src/bootstrap.js";
import { discoverDataRoots } from "../src/storage/index.js";

const config = {
  modelId: "test-model",
  baseURL: "http://localhost:11434/v1",
};

test("reopens the most recent session from the configured data root", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-bootstrap-"));
  const dataRootPath = join(temporaryPath, ".daijob");
  try {
    const firstRuntime = await createApplicationRuntime(config, { dataRootPath });
    const restartedRuntime = await createApplicationRuntime(config, { dataRootPath });

    expect(firstRuntime.initialSessions[0]?.kind).toBe("agent");
    expect(restartedRuntime.initialSessionId).toBe(firstRuntime.initialSessionId);
    expect(restartedRuntime.initialSessions[0]?.id).toBe(firstRuntime.initialSessionId);
    expect(restartedRuntime.getConversation(firstRuntime.initialSessionId).sessionId).toBe(
      firstRuntime.initialSessionId,
    );
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
});

test("initializes only the data root selected on first run", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-first-run-"));
  const homeDirectory = join(temporaryPath, "home");
  const currentDirectory = join(temporaryPath, "project");
  try {
    const selection = await discoverDataRoots({ homeDirectory, currentDirectory });
    expect(selection.kind).toBe("none");
    if (selection.kind !== "none") {
      throw new Error("Expected first-run choice.");
    }
    const local = selection.candidates.find((candidate) => candidate.scope === "local")!;
    const global = selection.candidates.find((candidate) => candidate.scope === "global")!;
    await createApplicationRuntime(config, { dataRootPath: local.path });

    await expect(access(join(local.path, "manifest.json"))).resolves.toBeUndefined();
    await expect(access(global.path)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
});

test("runs deterministic commands and requires a Profile before starting Agent", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-command-runtime-"));
  const dataRootPath = join(temporaryPath, ".daijob");

  try {
    const runtime = await createApplicationRuntime(undefined, { dataRootPath });
    const created = await runtime.executeSlashCommand({
      command: '/agent "命令会话"',
      sessionId: runtime.initialSessionId,
    });
    expect(created).toMatchObject({
      status: "unavailable",
      reason: "尚未创建个人信息。",
      suggestion: expect.stringContaining("/add"),
    });

    const listed = await runtime.executeCommand({
      entryPoint: "shell",
      sessionId: runtime.initialSessionId,
      toolId: "session.list",
      input: {},
      approved: true,
    });
    expect(listed).toMatchObject({
      status: "completed",
      presentation: { kind: "session-list" },
    });
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
});
