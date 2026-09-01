export type AgentEvent =
  | {
      type: "message.delta";
      text: string;
    }
  | {
      type: "message.completed";
    }
  | {
      type: "error";
      error: Error;
    };
