export type AgentEvent =
  | {
      type: "message.delta";
      text: string;
    }
  | {
      type: "tool.status";
      toolCallId: string;
      status: "running" | "completed" | "failed";
      message: string;
      presentation?: unknown;
    }
  | {
      type: "interaction.requested";
      toolCallId: string;
      interaction: unknown;
    }
  | {
      type: "interaction.resolved";
      toolCallId: string;
      outcome: "completed" | "rejected" | "cancelled" | "failed";
    }
  | {
      type: "message.completed";
      text: string;
    }
  | {
      type: "error";
      error: Error;
    };
