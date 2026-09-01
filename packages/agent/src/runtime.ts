import type { AgentEvent } from "./events.js";

export interface Agent {
  run(input: string): AsyncIterable<AgentEvent>;
}

export function createEchoAgent(): Agent {
  return {
    async *run(input) {
      yield {
        type: "message.delta",
        text: input,
      };
      yield {
        type: "message.completed",
      };
    },
  };
}
