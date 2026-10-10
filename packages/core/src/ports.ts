import type { z } from "zod";
import type { RetrievedPassage, Task } from "./contracts.js";
export interface WorkspaceStore {
  transaction<T>(run: () => T): T;
  get<S extends z.ZodType>(kind: string, id: string, schema: S): z.output<S>;
  find<S extends z.ZodType>(kind: string, id: string, schema: S): z.output<S> | null;
  list<S extends z.ZodType>(kind: string, schema: S): z.output<S>[];
  put(kind: string, id: string, data: unknown): void;
  remove(kind: string, id: string): void;
  replacePassages(sourceId: string, passages: RetrievedPassage[]): void;
  passages(): RetrievedPassage[];
  keywordIds(terms: string[]): string[];
  vectors(signature: string): Map<string, number[]>;
  saveVectors(signature: string, passages: RetrievedPassage[], vectors: number[][]): void;
}
export interface Generator {
  generate(system: string, prompt: string, signal: AbortSignal): Promise<string>;
}
export interface TaskRunner {
  start(
    kind: string,
    run: (
      signal: AbortSignal,
      progress: (value: number, message: string) => void,
    ) => Promise<string>,
  ): Task;
}
