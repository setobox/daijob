import { ref } from "vue";
export const notice = ref("");
export const errorNotice = ref("");
export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const response = await fetch(`/api${path}`, { ...options, headers });
  const value: unknown = await response.json();
  if (!response.ok)
    throw new Error(
      typeof value === "object" && value && "message" in value
        ? String(value.message)
        : "操作未完成。",
    );
  return value as T;
}
export function json(method: string, body: unknown): RequestInit {
  return { method, body: JSON.stringify(body) };
}
export async function attempt(action: () => Promise<void>) {
  errorNotice.value = "";
  try {
    await action();
  } catch (e) {
    errorNotice.value = e instanceof Error ? e.message : "操作未完成。";
  }
}
export function date(value: string) {
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
