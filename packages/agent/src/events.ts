export type AgentEvent =
  | {
      type: "message.delta";
      text: string;
    }
  | {
      type: "message.completed";
      text: string;
    }
  | {
      type: "error";
      error: Error;
    };
