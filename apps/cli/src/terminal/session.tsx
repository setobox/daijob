import { render, type RenderOptions } from "ink";
import { App } from "./app.tsx";
import type { ProfileStore } from "../features/profile/store.ts";

/** Own terminal teardown, including exceptions outside the React tree. */
export async function runTerminal(
  store: ProfileStore,
  options: RenderOptions = {},
  events: Pick<NodeJS.EventEmitter, "once" | "removeListener"> = process,
): Promise<void> {
  let instance: ReturnType<typeof render> | undefined;
  let fatalError: Error | undefined;
  const stop = () => instance?.unmount();
  const fail = (error: unknown) => {
    fatalError = error instanceof Error ? error : new Error("未处理的终端错误");
    // Ink 8's public unmount wrapper discards arguments; retain the error here.
    instance?.unmount();
  };
  try {
    instance = render(<App store={store} />, { ...options, alternateScreen: true });
    events.once("SIGINT", stop);
    events.once("SIGTERM", stop);
    events.once("uncaughtException", fail);
    events.once("unhandledRejection", fail);
    await instance.waitUntilExit();
    if (fatalError) throw fatalError;
  } finally {
    instance?.unmount();
    events.removeListener("SIGINT", stop);
    events.removeListener("SIGTERM", stop);
    events.removeListener("uncaughtException", fail);
    events.removeListener("unhandledRejection", fail);
  }
}
