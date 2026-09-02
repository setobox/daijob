import { randomUUID } from "node:crypto";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { manifestSchema, schemaVersion, type Manifest } from "../domain/index.js";
import { DataStoreError, hasErrorCode } from "./errors.js";
import { nodeDataFileSystem, type DataFileSystem } from "./file-system.js";

const dataDirectories = ["profiles", "jobs", "sessions", "resumes", "exports"] as const;
const manifestPath = "manifest.json";
const unsafeFileNamePattern = /[<>:"/\\|?*]/u;

export interface LocalDataStoreOptions {
  fileSystem?: DataFileSystem;
  now?: () => Date;
}

export interface VersionedMarkdownResult {
  absolutePath: string;
  relativePath: string;
  version: number;
}

function formatValidationIssues(error: z.ZodError): string {
  const fields = [...new Set(error.issues.map((issue) => issue.path.join(".") || "root"))];
  return fields.join("、");
}

function isSafeFileStem(fileStem: string): boolean {
  return (
    fileStem.length > 0 &&
    fileStem === fileStem.trim() &&
    fileStem !== "." &&
    fileStem !== ".." &&
    !unsafeFileNamePattern.test(fileStem) &&
    !Array.from(fileStem).some((character) => character.codePointAt(0)! < 32)
  );
}

export class LocalDataStore {
  readonly rootPath: string;
  readonly #fileSystem: DataFileSystem;
  readonly #now: () => Date;

  constructor(rootPath: string, options: LocalDataStoreOptions = {}) {
    this.rootPath = resolve(rootPath);
    this.#fileSystem = options.fileSystem ?? nodeDataFileSystem;
    this.#now = options.now ?? (() => new Date());
  }

  resolvePath(relativePath: string): string {
    if (!relativePath || isAbsolute(relativePath)) {
      throw new DataStoreError({
        code: "unsafe-path",
        message: "数据路径必须是 .daijob 目录内的相对路径。",
        path: relativePath,
      });
    }

    const absolutePath = resolve(this.rootPath, relativePath);
    const pathFromRoot = relative(this.rootPath, absolutePath);

    if (pathFromRoot === ".." || pathFromRoot.startsWith(`..${sep}`) || isAbsolute(pathFromRoot)) {
      throw new DataStoreError({
        code: "unsafe-path",
        message: "拒绝访问 .daijob 数据目录之外的路径。",
        path: relativePath,
      });
    }

    return absolutePath;
  }

  async initialize(): Promise<Manifest> {
    await this.#createDirectory(this.rootPath);
    await Promise.all(
      dataDirectories.map((directory) => this.#createDirectory(this.resolvePath(directory))),
    );

    if (await this.#exists(this.resolvePath(manifestPath))) {
      return this.readManifest();
    }

    const timestamp = this.#now().toISOString();
    const manifest: Manifest = {
      schemaVersion,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await this.writeManifest(manifest);
    return manifest;
  }

  async readManifest(): Promise<Manifest> {
    const value = await this.#readJsonValue(manifestPath);
    const versionResult = z.object({ schemaVersion: z.number() }).passthrough().safeParse(value);

    if (versionResult.success && versionResult.data.schemaVersion !== schemaVersion) {
      throw new DataStoreError({
        code: "unsupported-schema-version",
        message: `数据目录使用不支持的 Schema 版本 ${versionResult.data.schemaVersion}，当前版本仅支持 ${schemaVersion}。请先升级 daijob。`,
        path: this.resolvePath(manifestPath),
      });
    }

    return this.#parseValue(manifestPath, value, manifestSchema);
  }

  async writeManifest(manifest: Manifest): Promise<void> {
    await this.writeJson(manifestPath, manifest, manifestSchema);
  }

  async readJson<Schema extends z.ZodType>(
    relativePath: string,
    schema: Schema,
  ): Promise<z.output<Schema>> {
    const value = await this.#readJsonValue(relativePath);
    return this.#parseValue(relativePath, value, schema);
  }

  async writeJson<Schema extends z.ZodType>(
    relativePath: string,
    value: z.input<Schema>,
    schema: Schema,
  ): Promise<void> {
    const parsedValue = this.#parseValue(relativePath, value, schema);
    const content = `${JSON.stringify(parsedValue, undefined, 2)}\n`;
    await this.#writeTextAtomically(relativePath, content);
  }

  async listJson<Schema extends z.ZodType>(
    relativeDirectoryPath: string,
    schema: Schema,
  ): Promise<z.output<Schema>[]> {
    const absoluteDirectoryPath = this.resolvePath(relativeDirectoryPath);
    let fileNames: string[];

    try {
      fileNames = await this.#fileSystem.readDirectory(absoluteDirectoryPath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法读取数据目录：${absoluteDirectoryPath}`,
        path: absoluteDirectoryPath,
        cause: error,
      });
    }

    const jsonFileNames = fileNames.filter((fileName) => fileName.endsWith(".json")).sort();
    return Promise.all(
      jsonFileNames.map((fileName) =>
        this.readJson(`${relativeDirectoryPath}/${fileName}`, schema),
      ),
    );
  }

  async listEntries(relativeDirectoryPath: string): Promise<string[]> {
    const absoluteDirectoryPath = this.resolvePath(relativeDirectoryPath);
    try {
      return await this.#fileSystem.readDirectory(absoluteDirectoryPath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法读取数据目录：${absoluteDirectoryPath}`,
        path: absoluteDirectoryPath,
        cause: error,
      });
    }
  }

  async readText(relativePath: string): Promise<string> {
    const absolutePath = this.resolvePath(relativePath);
    try {
      return await this.#fileSystem.readText(absolutePath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法读取数据文件：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async writeNewText(relativePath: string, content: string): Promise<string> {
    const absolutePath = this.resolvePath(relativePath);
    await this.#createDirectory(dirname(absolutePath));
    try {
      await this.#fileSystem.writeText(absolutePath, content, { exclusive: true });
      return absolutePath;
    } catch (error) {
      throw new DataStoreError({
        code: hasErrorCode(error, "EEXIST") ? "file-exists" : "io-error",
        message: hasErrorCode(error, "EEXIST")
          ? `拒绝覆盖已有数据文件：${absolutePath}`
          : `无法创建数据文件：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async removeFile(relativePath: string): Promise<void> {
    const absolutePath = this.resolvePath(relativePath);

    try {
      await this.#fileSystem.remove(absolutePath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法删除数据文件：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async removeDirectory(relativePath: string): Promise<void> {
    const absolutePath = this.resolvePath(relativePath);
    try {
      await this.#fileSystem.removeDirectory(absolutePath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法删除数据目录：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async writeVersionedMarkdown(
    directoryPath: string,
    fileStem: string,
    content: string,
  ): Promise<VersionedMarkdownResult> {
    if (!isSafeFileStem(fileStem)) {
      throw new DataStoreError({
        code: "unsafe-path",
        message: "Markdown 文件名包含不安全字符。",
        path: fileStem,
      });
    }

    const absoluteDirectoryPath = this.resolvePath(directoryPath);
    await this.#createDirectory(absoluteDirectoryPath);

    for (let version = 1; version < Number.MAX_SAFE_INTEGER; version += 1) {
      const relativePath = `${directoryPath}/${fileStem}(${version}).md`;
      const absolutePath = this.resolvePath(relativePath);

      try {
        await this.#fileSystem.writeText(absolutePath, content, { exclusive: true });
        return { absolutePath, relativePath, version };
      } catch (error) {
        if (hasErrorCode(error, "EEXIST")) {
          continue;
        }

        throw new DataStoreError({
          code: "io-error",
          message: `无法创建 Markdown 文件：${absolutePath}`,
          path: absolutePath,
          cause: error,
        });
      }
    }

    throw new DataStoreError({
      code: "io-error",
      message: "无法为 Markdown 文件分配可用版本号。",
      path: absoluteDirectoryPath,
    });
  }

  #parseValue<Schema extends z.ZodType>(
    relativePath: string,
    value: unknown,
    schema: Schema,
  ): z.output<Schema> {
    const result = schema.safeParse(value);

    if (!result.success) {
      throw new DataStoreError({
        code: "invalid-data",
        message: `数据格式不正确（${formatValidationIssues(result.error)}）：${this.resolvePath(relativePath)}`,
        path: this.resolvePath(relativePath),
        cause: result.error,
      });
    }

    return result.data;
  }

  async #readJsonValue(relativePath: string): Promise<unknown> {
    const absolutePath = this.resolvePath(relativePath);
    let content: string;

    try {
      content = await this.#fileSystem.readText(absolutePath);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法读取数据文件：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }

    try {
      return JSON.parse(content) as unknown;
    } catch (error) {
      throw new DataStoreError({
        code: "invalid-data",
        message: `JSON 文件已损坏，无法读取：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async #writeTextAtomically(relativePath: string, content: string): Promise<void> {
    const absolutePath = this.resolvePath(relativePath);
    await this.#createDirectory(dirname(absolutePath));
    const temporaryPath = resolve(
      dirname(absolutePath),
      `.${randomUUID()}.${relative(dirname(absolutePath), absolutePath)}.tmp`,
    );

    try {
      await this.#fileSystem.writeText(temporaryPath, content, { exclusive: true });
      await this.#fileSystem.rename(temporaryPath, absolutePath);
    } catch (error) {
      try {
        await this.#fileSystem.remove(temporaryPath);
      } catch {
        // The original write error is more useful than temporary-file cleanup failures.
      }

      throw new DataStoreError({
        code: "io-error",
        message: `无法安全写入数据文件：${absolutePath}`,
        path: absolutePath,
        cause: error,
      });
    }
  }

  async #exists(path: string): Promise<boolean> {
    try {
      await this.#fileSystem.access(path);
      return true;
    } catch (error) {
      if (hasErrorCode(error, "ENOENT")) {
        return false;
      }

      throw new DataStoreError({
        code: "io-error",
        message: `无法检查数据路径：${path}`,
        path,
        cause: error,
      });
    }
  }

  async #createDirectory(path: string): Promise<void> {
    try {
      await this.#fileSystem.createDirectory(path);
    } catch (error) {
      throw new DataStoreError({
        code: "io-error",
        message: `无法创建数据目录：${path}`,
        path,
        cause: error,
      });
    }
  }
}
