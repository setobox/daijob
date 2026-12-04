import { useQuery } from "@tanstack/react-query";
import { z } from "zod/mini";

const healthSchema = z.object({ ok: z.literal(true), version: z.string() });

async function checkHealth({ signal }: { signal: AbortSignal }) {
  const response = await fetch("/api/health", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!response.ok) throw new Error("本地服务未响应");
  return z.parse(healthSchema, await response.json());
}

export function useServiceHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: checkHealth,
    retry: false,
    staleTime: 10_000,
  });
}
