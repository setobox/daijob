import { streamText, type LanguageModel, type ModelMessage } from "ai";

export type { ModelMessage } from "ai";

export interface ModelRequest {
  messages: ModelMessage[];
  system?: string;
  signal?: AbortSignal;
}

export interface ModelResponse {
  textStream: AsyncIterable<string>;
  text: PromiseLike<string>;
}

export interface Model {
  stream(request: ModelRequest): ModelResponse;
}

export interface CreateModelOptions {
  languageModel: LanguageModel;
}

export function createModel({ languageModel }: CreateModelOptions): Model {
  return {
    stream(request) {
      const result = streamText({
        model: languageModel,
        messages: request.messages,
        ...(request.system === undefined ? {} : { system: request.system }),
        ...(request.signal === undefined ? {} : { abortSignal: request.signal }),
      });

      return {
        textStream: result.textStream,
        text: result.text,
      };
    },
  };
}
