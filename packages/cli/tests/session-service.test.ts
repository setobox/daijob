import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createSessionService } from "../src/sessions/index.js";
import { LocalDataStore } from "../src/storage/index.js";

const firstTimestamp = "2026-09-02T00:00:00.000Z";
const secondTimestamp = "2026-09-02T00:01:00.000Z";

function sequence<T>(values: T[]): () => T {
  let index = 0;
  return () => {
    const value = values[index];
    index += 1;

    if (value === undefined) {
      throw new Error("Sequence exhausted.");
    }

    return value;
  };
}

async function withTemporaryStore(run: (store: LocalDataStore) => Promise<void>): Promise<void> {
  const temporaryPath = await mkdtemp(join(tmpdir(), "daijob-sessions-"));
  const store = new LocalDataStore(join(temporaryPath, ".daijob"), {
    now: () => new Date(firstTimestamp),
  });

  try {
    await store.initialize();
    await run(store);
  } finally {
    await rm(temporaryPath, { force: true, recursive: true });
  }
}

test("creates, lists, and reloads sessions by most recent update", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store, {
      createId: sequence(["session-1", "session-2"]),
      now: sequence([new Date(firstTimestamp), new Date(secondTimestamp)]),
    });

    const first = await sessions.create({ kind: "agent", title: "First" });
    const second = await sessions.create({
      kind: "job",
      title: "Second",
      profileId: "profile-1",
      jobId: "job-1",
    });

    expect((await sessions.list()).map((session) => session.id)).toEqual([
      "session-2",
      "session-1",
    ]);
    expect(await sessions.getMostRecent()).toEqual(second);
    expect(await sessions.get(first.id)).toEqual(first);
    expect(await store.readManifest()).toMatchObject({
      lastSessionId: "session-2",
      updatedAt: secondTimestamp,
    });
  });
});

test("rejects unsafe session identifiers before resolving a file", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store);

    await expect(sessions.get("../manifest")).rejects.toMatchObject({
      code: "invalid-data",
      message: "会话 ID 格式不正确。",
    });
  });
});

test("deletes only the session record and advances the recent-session pointer", async () => {
  await withTemporaryStore(async (store) => {
    const sessions = createSessionService(store, {
      createId: sequence(["session-1", "session-2"]),
      now: sequence([
        new Date(firstTimestamp),
        new Date(secondTimestamp),
        new Date(secondTimestamp),
      ]),
    });
    const first = await sessions.create({ kind: "agent", title: "First" });
    const second = await sessions.create({ kind: "agent", title: "Second" });

    await sessions.delete(second.id);

    expect(await sessions.list()).toEqual([first]);
    expect(await store.readManifest()).toMatchObject({ lastSessionId: first.id });
    await expect(sessions.get(second.id)).rejects.toMatchObject({ code: "io-error" });
  });
});
