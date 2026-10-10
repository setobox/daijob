import type { z } from "zod";
import { DomainError } from "./domain.js";
export function parseGenerated<S extends z.ZodType>(text: string, schema: S): z.output<S> {
  try {
    return schema.parse(
      JSON.parse(
        text
          .trim()
          .replace(/^```(?:json)?\s*/u, "")
          .replace(/\s*```$/u, ""),
      ),
    );
  } catch {
    throw new DomainError("模型未返回符合约定的完整结果，未保存任何修改，请重试。", 502);
  }
}
