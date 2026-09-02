import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { discoverDataRoots, nodeDataFileSystem } from "../src/storage/index.js";

async function withTemporaryDirectory(run: (rootPath: string) => Promise<void>): Promise<void> {
  const rootPath = await mkdtemp(join(tmpdir(), "daijob-roots-"));

  try {
    await run(rootPath);
  } finally {
    await rm(rootPath, { force: true, recursive: true });
  }
}

test("requires a choice when neither data root exists", async () => {
  await withTemporaryDirectory(async (rootPath) => {
    const result = await discoverDataRoots({
      homeDirectory: join(rootPath, "home"),
      currentDirectory: join(rootPath, "project"),
    });

    expect(result.kind).toBe("none");
    expect(result.candidates).toEqual([
      { scope: "global", path: join(rootPath, "home", ".daijob"), exists: false },
      { scope: "local", path: join(rootPath, "project", ".daijob"), exists: false },
    ]);
  });
});

test("automatically selects the only existing data root", async () => {
  await withTemporaryDirectory(async (rootPath) => {
    const localRoot = join(rootPath, "project", ".daijob");
    await mkdir(localRoot, { recursive: true });

    const result = await discoverDataRoots({
      homeDirectory: join(rootPath, "home"),
      currentDirectory: join(rootPath, "project"),
    });

    expect(result.kind).toBe("automatic");
    if (result.kind === "automatic") {
      expect(result.candidate).toEqual({ scope: "local", path: localRoot, exists: true });
    }
  });
});

test("returns both existing roots for interactive selection", async () => {
  await withTemporaryDirectory(async (rootPath) => {
    const globalRoot = join(rootPath, "home", ".daijob");
    const localRoot = join(rootPath, "project", ".daijob");
    await Promise.all([
      mkdir(globalRoot, { recursive: true }),
      mkdir(localRoot, { recursive: true }),
    ]);

    const result = await discoverDataRoots({
      homeDirectory: join(rootPath, "home"),
      currentDirectory: join(rootPath, "project"),
    });

    expect(result).toEqual({
      kind: "choice",
      candidates: [
        { scope: "global", path: globalRoot, exists: true },
        { scope: "local", path: localRoot, exists: true },
      ],
    });
  });
});

test("deduplicates global and local roots when the current directory is home", async () => {
  await withTemporaryDirectory(async (rootPath) => {
    const sharedDirectory = join(rootPath, "home");
    const sharedRoot = join(sharedDirectory, ".daijob");
    await mkdir(sharedRoot, { recursive: true });

    const result = await discoverDataRoots({
      homeDirectory: sharedDirectory,
      currentDirectory: sharedDirectory,
    });

    expect(result).toEqual({
      kind: "automatic",
      candidate: { scope: "global", path: sharedRoot, exists: true },
      candidates: [{ scope: "global", path: sharedRoot, exists: true }],
    });
  });
});

test("reports inaccessible roots instead of treating them as missing", async () => {
  await expect(
    discoverDataRoots({
      homeDirectory: "C:\\home",
      currentDirectory: "C:\\project",
      fileSystem: {
        ...nodeDataFileSystem,
        async access() {
          throw Object.assign(new Error("access denied"), { code: "EACCES" });
        },
      },
    }),
  ).rejects.toMatchObject({
    code: "io-error",
    message: expect.stringContaining("无法检查数据目录"),
  });
});
