import { toolInvocationRecordSchema } from "../domain/index.js";
import type { ToolDefinition, ToolEntryPoint, ToolExposure } from "./types.js";

function isExposed(
  definition: ToolDefinition<unknown, unknown>,
  entryPoint: ToolEntryPoint,
): boolean {
  return entryPoint === "tui" || definition.expose[entryPoint satisfies ToolExposure];
}

export class ToolRegistry {
  readonly #definitions = new Map<string, ToolDefinition<unknown, unknown>>();

  register<Input, Output>(definition: ToolDefinition<Input, Output>): this {
    if (!toolInvocationRecordSchema.shape.toolId.safeParse(definition.id).success) {
      throw new Error(`工具 ID 格式不正确：${definition.id}`);
    }

    if (this.#definitions.has(definition.id)) {
      throw new Error(`工具已注册：${definition.id}`);
    }

    this.#definitions.set(definition.id, definition as unknown as ToolDefinition<unknown, unknown>);
    return this;
  }

  get(toolId: string): ToolDefinition<unknown, unknown> | undefined {
    return this.#definitions.get(toolId);
  }

  getForEntryPoint(
    toolId: string,
    entryPoint: ToolEntryPoint,
  ): ToolDefinition<unknown, unknown> | undefined {
    const definition = this.get(toolId);
    return definition && isExposed(definition, entryPoint) ? definition : undefined;
  }

  list(entryPoint: ToolEntryPoint): ToolDefinition<unknown, unknown>[] {
    return [...this.#definitions.values()].filter((definition) =>
      isExposed(definition, entryPoint),
    );
  }
}
