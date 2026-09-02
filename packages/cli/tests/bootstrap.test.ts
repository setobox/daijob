import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createApplicationRuntime } from "../src/bootstrap.js";

test("reopens the most recent session from the configured data root", async () => {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-bootstrap-"));
  const dataRootPath = join(temporaryPath, ".daijob");
  const config = {
    modelId: "test-model",
    baseURL: "http://localhost:11434/v1",
  };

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
