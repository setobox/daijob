export class DomainError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export function conflict(): never {
  throw new DomainError("内容已被修改，请刷新并重新比较后保存。", 409);
}
export function now() {
  return new Date().toISOString();
}
export function same(a: unknown, b: unknown): boolean {
  function ordered(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(ordered);
    if (v !== null && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, x]) => [k, ordered(x)]),
      );
    return v;
  }
  return JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
}
