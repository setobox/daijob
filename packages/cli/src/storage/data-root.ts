import { homedir } from "node:os";
import { resolve } from "node:path";
import { DataStoreError, hasErrorCode } from "./errors.js";
import { nodeDataFileSystem, type DataFileSystem } from "./file-system.js";

export type DataRootScope = "global" | "local";

export interface DataRootCandidate {
  scope: DataRootScope;
  path: string;
  exists: boolean;
}

export type DataRootSelection =
  | { kind: "none"; candidates: DataRootCandidate[] }
  | { kind: "automatic"; candidate: DataRootCandidate; candidates: DataRootCandidate[] }
  | { kind: "choice"; candidates: DataRootCandidate[] };

export interface DiscoverDataRootsOptions {
  homeDirectory?: string;
  currentDirectory?: string;
  fileSystem?: DataFileSystem;
}

async function exists(fileSystem: DataFileSystem, path: string): Promise<boolean> {
  try {
    await fileSystem.access(path);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      return false;
    }

    throw new DataStoreError({
      code: "io-error",
      message: `无法检查数据目录：${path}`,
      path,
      cause: error,
    });
  }
}

export async function discoverDataRoots({
  homeDirectory = homedir(),
  currentDirectory = process.cwd(),
  fileSystem = nodeDataFileSystem,
}: DiscoverDataRootsOptions = {}): Promise<DataRootSelection> {
  const globalPath = resolve(homeDirectory, ".daijob");
  const localPath = resolve(currentDirectory, ".daijob");
  const paths =
    globalPath === localPath
      ? ([{ scope: "global", path: globalPath }] as const)
      : ([
          { scope: "global", path: globalPath },
          { scope: "local", path: localPath },
        ] as const);
  const candidates = await Promise.all(
    paths.map(async (candidate) => ({
      ...candidate,
      exists: await exists(fileSystem, candidate.path),
    })),
  );
  const availableCandidates = candidates.filter((candidate) => candidate.exists);

  if (availableCandidates.length === 0) {
    return { kind: "none", candidates };
  }

  if (availableCandidates.length === 1) {
    return {
      kind: "automatic",
      candidate: availableCandidates[0]!,
      candidates,
    };
  }

  return { kind: "choice", candidates: availableCandidates };
}
