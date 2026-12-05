import type { FactEntry, FactLibrary } from "@daijob/core/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { libraryKey, searchKey, writeFact, type FactChange } from "./facts-api.ts";

function optimisticEntry(change: FactChange): FactEntry | undefined {
  if (change.kind === "restore") return change.target;
  if (!change.current) return undefined;
  if (change.kind === "archive")
    return { ...change.current, fact: { ...change.current.fact, status: "archived" } };
  return { ...change.current, draft: change.draft };
}

export function useFactMutation() {
  const client = useQueryClient();
  function update(id: string, entry: FactEntry | undefined, index?: number) {
    client.setQueryData<FactLibrary>(libraryKey, (library) => {
      if (!library) return library;
      const entries = [...library.entries];
      const existing = entries.findIndex((item) => item.fact.id === id);
      if (existing >= 0) entries.splice(existing, 1);
      if (entry?.fact.status === "active")
        entries.splice(index ?? (existing < 0 ? entries.length : existing), 0, entry);
      return { ...library, entries };
    });
  }
  const mutation = useMutation({
    mutationFn: writeFact,
    async onMutate(change) {
      await client.cancelQueries({ queryKey: libraryKey });
      const entries = client.getQueryData<FactLibrary>(libraryKey)?.entries ?? [];
      const index = entries.findIndex((item) => item.fact.id === change.id);
      update(change.id, optimisticEntry(change));
      return { before: entries[index], index: Math.max(0, index) };
    },
    onError(_error, change, context) {
      if (context) update(change.id, context.before, context.index);
    },
    onSuccess(entry, change) {
      update(change.id, entry);
      void client.invalidateQueries({ queryKey: searchKey });
    },
  });
  return { mutate: mutation.mutateAsync, update };
}
