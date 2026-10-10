import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vite-plus/test";
import { createApplicationRuntime } from "../src/bootstrap.js";

test("real SDK failures cannot print their raw response or persist credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "daijob-model-boundary-"));
  const secret = "sk-private-error-body";
  const server = createServer((_request, response) => {
    response.writeHead(400, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        error: {
          message: `System messages are not allowed ${secret}`,
          type: "invalid_request_error",
          code: "unsupported_value",
        },
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected local mock port");
    const runtime = await createApplicationRuntime(
      { modelId: "test", baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: secret },
      { dataRootPath: root },
    );
    const session = await runtime.createConversation!();
    const events = [];
    for await (const event of runtime.getConversation(session.id).run("你好")) events.push(event);
    expect(events).toContainEqual({
      type: "error",
      error: expect.objectContaining({ kind: "unsupported-system-message" }),
    });
    expect(log).not.toHaveBeenCalled();
    expect(await readFile(join(root, "sessions", `${session.id}.json`), "utf8")).not.toContain(
      secret,
    );
  } finally {
    log.mockRestore();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(root, { recursive: true, force: true });
  }
});
