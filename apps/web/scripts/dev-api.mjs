import { startServer } from "../../server/dist/main.mjs";

const server = await startServer({ port: Number(process.argv[2] ?? 4318) });
process.stdout.write(`${server.url}\n`);

await new Promise((resolve) => {
  process.once("SIGINT", resolve);
  process.once("SIGTERM", resolve);
});
await server.close();
