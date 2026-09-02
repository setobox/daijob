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
