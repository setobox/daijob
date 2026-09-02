export type JobErrorCode =
  | "empty-jd"
  | "file-not-found"
  | "unsupported-format"
  | "damaged-document"
  | "file-too-large"
  | "invalid-analysis"
  | "job-not-found";

export class JobError extends Error {
  readonly code: JobErrorCode;
  readonly suggestion: string | undefined;

  constructor(code: JobErrorCode, message: string, suggestion?: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "JobError";
    this.code = code;
    this.suggestion = suggestion;
  }
}
