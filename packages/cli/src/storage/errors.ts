export type DataStoreErrorCode =
  | "invalid-data"
  | "unsupported-schema-version"
  | "unsafe-path"
  | "file-exists"
  | "io-error";

export interface DataStoreErrorOptions {
  code: DataStoreErrorCode;
  message: string;
  path?: string;
  cause?: unknown;
}

export class DataStoreError extends Error {
  readonly code: DataStoreErrorCode;
  readonly path: string | undefined;

  constructor({ code, message, path, cause }: DataStoreErrorOptions) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "DataStoreError";
    this.code = code;
    this.path = path;
  }
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === code
  );
}

export function dataStoreErrorToUserMessage(error: DataStoreError): string {
  const recovery: Record<DataStoreErrorCode, string> = {
    "invalid-data": "请先备份并修复该数据文件；daijob 不会自动覆盖损坏内容。",
    "unsupported-schema-version": "请升级 daijob 后重试，不要手工降低 Schema 版本。",
    "unsafe-path": "请选择 .daijob 数据目录内部的安全路径。",
    "file-exists": "已有文件保持不变；请使用新的版本化文件名。",
    "io-error": "请检查数据目录是否存在、当前用户是否有读写权限，以及磁盘空间是否充足。",
  };
  return `${error.message}\n${recovery[error.code]}`;
}
