import { render, type RenderOptions } from "ink";
import { App } from "./app.tsx";
import type { ProfileStore } from "../features/profile/store.ts";
import { createMouseInput, mouseEnable, mouseDisable } from "./mouse.ts";
import { createClipboard } from "./clipboard.ts";
import { compatibleProvider } from "../features/providers/compatible.ts";

/** Own terminal teardown, including exceptions outside the React tree. */
export async function runTerminal(
  store: ProfileStore,
  options: RenderOptions = {},
  events: Pick<NodeJS.EventEmitter, "once" | "removeListener"> = process,
): Promise<void> {
  let instance: ReturnType<typeof render> | undefined;
  let fatalError: Error | undefined;
  let requestExit: (() => void) | null = null;
  const source = options.stdin ?? process.stdin;
  const output = options.stdout ?? process.stdout;
  const interactive =
    options.interactive ?? ("isTTY" in output && Boolean(output.isTTY) && !process.env.CI);
  const adapter = interactive ? createMouseInput(source) : undefined;
  const stop = () => {
    if (requestExit) requestExit();
    else instance?.unmount();
  };
  const fail = (error: unknown) => {
    fatalError = error instanceof Error ? error : new Error("未处理的终端错误");
    // Ink 8's public unmount wrapper discards arguments; retain the error here.
    instance?.unmount();
  };
  try {
    instance = render(
      <App
        store={store}
        clipboard={createClipboard()}
        connectionProbe={compatibleProvider().probe}
        registerExit={(handler) => {
          requestExit = handler;
        }}
        {...(adapter ? { mouse: adapter.mouse } : {})}
      />,
      {
        ...options,
        ...(adapter ? { stdin: adapter.stdin } : {}),
        alternateScreen: true,
        exitOnCtrlC: false,
      },
    );
    if (adapter) {
      output.write(mouseEnable);
      adapter.start();
    }
    events.once("SIGINT", stop);
    events.once("SIGTERM", stop);
    events.once("uncaughtException", fail);
    events.once("unhandledRejection", fail);
    await instance.waitUntilExit();
    if (fatalError) throw fatalError;
  } finally {
    instance?.unmount();
    if (adapter) {
      output.write(mouseDisable);
      adapter.close();
    }
    events.removeListener("SIGINT", stop);
    events.removeListener("SIGTERM", stop);
    events.removeListener("uncaughtException", fail);
    events.removeListener("unhandledRejection", fail);
  }
}
