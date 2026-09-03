import { access, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { profileRecordSchema, type ProfileRecord } from "../src/domain/index.js";
import {
  DataStoreError,
  dataStoreErrorToUserMessage,
  LocalDataStore,
  nodeDataFileSystem,
  type DataFileSystem,
} from "../src/storage/index.js";

const timestamp = "2026-09-02T00:00:00.000Z";
const profile: ProfileRecord = {
  id: "profile-1",
  name: "示例用户",
  targetRole: "TypeScript Engineer",
  markdownPath: "profiles/profile-1/示例用户-TypeScript Engineer(1).md",
  createdAt: timestamp,
  updatedAt: timestamp,
};

async function withTemporaryStore(
  run: (store: LocalDataStore, rootPath: string) => Promise<void>,
): Promise<void> {
  const rootPath = await mkdtemp(join(tmpdir(), "daijob-store-"));
  const store = new LocalDataStore(join(rootPath, ".daijob"), {
    now: () => new Date(timestamp),
  });

  try {
    await run(store, rootPath);
  } finally {
    await rm(rootPath, { force: true, recursive: true });
  }
}

test("initializes and reloads a versioned data directory", async () => {
  await withTemporaryStore(async (store) => {
    const manifest = await store.initialize();
    const reloadedManifest = await store.initialize();

    expect(manifest).toEqual({
      schemaVersion: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    expect(reloadedManifest).toEqual(manifest);

    await Promise.all(
      ["profiles", "jobs", "sessions", "resumes", "exports"].map((directory) =>
        access(store.resolvePath(directory)),
      ),
    );
  });
});

test("atomically creates, updates, and reads validated JSON", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();
    const recordPath = "profiles/profile-1/profile.json";
    await store.writeJson(recordPath, profile, profileRecordSchema);
    await store.writeJson(
      recordPath,
      { ...profile, targetRole: "Senior TypeScript Engineer" },
      profileRecordSchema,
    );

    const result = await store.readJson(recordPath, profileRecordSchema);

    expect(result.targetRole).toBe("Senior TypeScript Engineer");
  });
});

test("validates JSON before creating a file", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();
    const recordPath = "profiles/profile-1/profile.json";

    await expect(
      store.writeJson(recordPath, { id: "profile-1" } as ProfileRecord, profileRecordSchema),
    ).rejects.toMatchObject({ code: "invalid-data" });
    await expect(access(store.resolvePath(recordPath))).rejects.toMatchObject({ code: "ENOENT" });
  });
});

test("reports corrupted and schema-invalid JSON without overwriting it", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();
    const recordPath = "profiles/profile-1/profile.json";
    const absolutePath = store.resolvePath(recordPath);
    await nodeDataFileSystem.createDirectory(join(absolutePath, ".."));
    await writeFile(absolutePath, "{not json", "utf8");

    await expect(store.readJson(recordPath, profileRecordSchema)).rejects.toMatchObject({
      code: "invalid-data",
      message: expect.stringContaining("JSON 文件已损坏"),
    });
    expect(await readFile(absolutePath, "utf8")).toBe("{not json");

    await writeFile(absolutePath, JSON.stringify({ id: "profile-1" }), "utf8");
    await expect(store.readJson(recordPath, profileRecordSchema)).rejects.toMatchObject({
      code: "invalid-data",
      message: expect.stringContaining("数据格式不正确"),
    });
  });
});

test("rejects unsupported manifest versions instead of replacing them", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();
    const absolutePath = store.resolvePath("manifest.json");
    await writeFile(absolutePath, "{damaged", "utf8");
    await expect(store.initialize()).rejects.toMatchObject({
      code: "invalid-data",
      message: expect.stringContaining("manifest.json"),
    });
    const unsupportedManifest = {
      schemaVersion: 2,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await writeFile(absolutePath, JSON.stringify(unsupportedManifest), "utf8");

    await expect(store.initialize()).rejects.toMatchObject({
      code: "unsupported-schema-version",
      message: expect.stringContaining("Schema 版本 2"),
    });
    expect(JSON.parse(await readFile(absolutePath, "utf8"))).toEqual(unsupportedManifest);
  });
});

test("reports a recoverable message when the data root is not writable", async () => {
  const store = new LocalDataStore("C:\\read-only\\.daijob", {
    fileSystem: {
      ...nodeDataFileSystem,
      async createDirectory() {
        throw Object.assign(new Error("access denied"), { code: "EACCES" });
      },
    },
  });

  try {
    await store.initialize();
    throw new Error("Expected initialization to fail.");
  } catch (error) {
    expect(error).toMatchObject({ code: "io-error", message: expect.stringContaining("无法创建") });
    if (!(error instanceof DataStoreError)) {
      throw error;
    }
    expect(dataStoreErrorToUserMessage(error)).toContain("读写权限");
  }
});

test("keeps the previous JSON and removes its temporary file when rename fails", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();
    const recordPath = "profiles/profile-1/profile.json";
    await store.writeJson(recordPath, profile, profileRecordSchema);

    const failingFileSystem: DataFileSystem = {
      ...nodeDataFileSystem,
      async rename() {
        throw Object.assign(new Error("rename failed"), { code: "EIO" });
      },
    };
    const failingStore = new LocalDataStore(store.rootPath, {
      fileSystem: failingFileSystem,
      now: () => new Date(timestamp),
    });

    await expect(
      failingStore.writeJson(
        recordPath,
        { ...profile, targetRole: "Should not be committed" },
        profileRecordSchema,
      ),
    ).rejects.toMatchObject({ code: "io-error" });

    expect(await store.readJson(recordPath, profileRecordSchema)).toEqual(profile);
    expect(
      (await readdir(store.resolvePath("profiles/profile-1"))).filter((name) =>
        name.endsWith(".tmp"),
      ),
    ).toEqual([]);
  });
});

test("creates versioned Markdown without overwriting existing content", async () => {
  await withTemporaryStore(async (store) => {
    await store.initialize();

    const first = await store.writeVersionedMarkdown(
      "profiles/profile-1",
      "示例用户-TypeScript Engineer",
      "first",
    );
    const second = await store.writeVersionedMarkdown(
      "profiles/profile-1",
      "示例用户-TypeScript Engineer",
      "second",
    );

    expect(first.version).toBe(1);
    expect(second.version).toBe(2);
    expect(first.relativePath).toBe("profiles/profile-1/示例用户-TypeScript Engineer(1).md");
    expect(second.relativePath).toBe("profiles/profile-1/示例用户-TypeScript Engineer(2).md");
    expect(await readFile(first.absolutePath, "utf8")).toBe("first");
    expect(await readFile(second.absolutePath, "utf8")).toBe("second");
  });
});

test("rejects paths outside the selected data root", async () => {
  await withTemporaryStore(async (store, rootPath) => {
    expect(() => store.resolvePath("../outside.json")).toThrow(DataStoreError);
    expect(() => store.resolvePath(join(rootPath, "outside.json"))).toThrow(DataStoreError);
    await expect(
      store.writeVersionedMarkdown("exports", "unsafe/name", "content"),
    ).rejects.toMatchObject({ code: "unsafe-path" });
  });
});
