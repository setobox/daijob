import { streamText, tool, type LanguageModel, type ModelMessage, type ToolSet } from "ai";
import type { ZodType } from "zod";

export type { JSONValue, ModelMessage } from "ai";

export interface ModelRequest {
  messages: ModelMessage[];
  system?: string;
  signal?: AbortSignal;
  tools?: readonly ModelToolDefinition[];
}

export interface ModelToolDefinition {
  name: string;
  description: string;
  inputSchema: ZodType;
}

export type ModelStreamEvent =
  | { type: "text.delta"; text: string }
  | {
      type: "tool.call";
      toolCallId: string;
      toolName: string;
      input: unknown;
    };

export interface ModelResponse {
  textStream: AsyncIterable<string>;
  text: PromiseLike<string>;
  eventStream?: AsyncIterable<ModelStreamEvent>;
  responseMessages?: PromiseLike<ModelMessage[]>;
}

export interface Model {
  readonly supportsToolCalling?: boolean;
  stream(request: ModelRequest): ModelResponse;
}

export interface CreateModelOptions {
  languageModel: LanguageModel;
}

export function createModel({ languageModel }: CreateModelOptions): Model {
  return {
    supportsToolCalling: true,
    stream(request) {
      const tools = request.tools?.reduce<ToolSet>((registered, definition) => {
        registered[definition.name] = tool({
          description: definition.description,
          inputSchema: definition.inputSchema,
        });
        return registered;
      }, {});
      const result = streamText({
        // Errors are consumed through the response streams and sanitized by the application.
        onError() {},
        model: languageModel,
        messages: request.messages,
        ...(request.system === undefined ? {} : { system: request.system }),
        ...(request.signal === undefined ? {} : { abortSignal: request.signal }),
        ...(tools && Object.keys(tools).length > 0 ? { tools } : {}),
      });

      return {
        textStream: result.textStream,
        text: result.text,
        responseMessages: result.responseMessages,
        eventStream: (async function* streamEvents() {
          for await (const part of result.fullStream) {
            if (part.type === "text-delta") {
              yield { type: "text.delta", text: part.text } as const;
            } else if (part.type === "tool-call") {
              yield {
                type: "tool.call",
                toolCallId: part.toolCallId,
                toolName: part.toolName,
                input: part.input,
              } as const;
            } else if (part.type === "error") {
              throw part.error;
            }
          }
        })(),
      };
    },
  };
}
