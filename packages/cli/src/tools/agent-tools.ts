import type { AgentTool } from "@daijob/agent";
import type { ToolExecutor } from "./executor.js";
import type { ToolRegistry } from "./registry.js";

const slashCommands: Readonly<Record<string, string>> = {
  help: "/help",
  "session.list": "/list",
  "agent.start": "/agent",
  "profile.add": "/add",
  "profile.refresh": "/refresh",
  "job.create": "/job",
  "resume.generate": "/resume generate",
  "resume.edit": "/resume edit",
  "content.export": "/export",
};

function toModelToolName(toolId: string): string {
  return toolId.replaceAll(/[^a-z0-9_-]/giu, "__");
}

export function createAgentTools(
  registry: ToolRegistry,
  executor: ToolExecutor,
  sessionId: string,
): AgentTool[] {
  const names = new Set<string>();

  return registry.list("agent").map((definition) => {
    const modelName = toModelToolName(definition.id);
    if (names.has(modelName)) {
      throw new Error(`工具名称转换后发生冲突：${modelName}`);
    }
    names.add(modelName);

    return {
      id: definition.id,
      modelName,
      title: definition.title,
      description: definition.description,
      inputSchema: definition.inputSchema,
      ...(slashCommands[definition.id] === undefined
        ? {}
        : { slashCommand: slashCommands[definition.id] }),
      execute({ toolCallId, input, signal }) {
        return executor.execute({
          toolId: definition.id,
          toolCallId,
          entryPoint: "agent",
          sessionId,
          input,
          ...(signal === undefined ? {} : { signal }),
        });
      },
    };
  });
}
