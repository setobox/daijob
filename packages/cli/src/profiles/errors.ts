export type ProfileErrorCode =
  | "file-not-found"
  | "file-too-large"
  | "unsupported-format"
  | "empty-document"
  | "scanned-pdf"
  | "damaged-document"
  | "template-not-found"
  | "invalid-draft"
  | "profile-not-selected";

export class ProfileError extends Error {
  readonly code: ProfileErrorCode;
  readonly suggestion: string;

  constructor(code: ProfileErrorCode, message: string, suggestion: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "ProfileError";
    this.code = code;
    this.suggestion = suggestion;
  }

  toUserMessage(): string {
    return `${this.message}\n${this.suggestion}`;
  }
}
