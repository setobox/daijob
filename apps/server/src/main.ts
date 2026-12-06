import { createAdaptorServer } from "@hono/node-server";
import { z } from "zod";
import { createApp } from "./app.ts";
import { resolveDataDir } from "./data-dir.ts";

const hostname = "127.0.0.1";
const portSchema = z.int().min(0).max(65_535);

export { createApp } from "./app.ts";
export { dataDirectoryId, resolveDataDir } from "./data-dir.ts";

export async function startServer(options: {
  dataDir?: string;
  port?: number;
  staticDir?: string;
  providerStream?: NonNullable<Parameters<typeof createApp>[0]["providerStream"]>;
}) {
  const port = portSchema.safeParse(options.port ?? 0);
  if (!port.success) throw new Error("端口必须是 0 到 65535 之间的整数");

  const app = createApp({ ...options, dataDir: resolveDataDir(options.dataDir) });
  const server = createAdaptorServer({
    hostname,
    overrideGlobalObjects: false,
    fetch: (request, { incoming }) => app.fetch(request, { port: incoming.socket.localPort }),
  });

  const url = await new Promise<string>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port.data, hostname, () => {
      server.off("error", reject);
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("无法获取本地服务端口"));
        return;
      }
      resolve(`http://${hostname}:${address.port}`);
    });
  }).catch((error: unknown) => {
    app.close();
    throw error;
  });

  let closing: Promise<void> | undefined;
  return {
    url,
    close() {
      app.close();
      closing ??= new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      }).finally(() => app.close());
      return closing;
    },
  };
}
