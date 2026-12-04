import { expect, it, vi } from "vite-plus/test";
import {
  compatibleProvider,
  ProviderFailure,
  type ProviderRequest,
  type ProviderEvent,
} from "./compatible.ts";
import { ProviderConfigSchema } from "./settings.ts";
import { parseProviderResult } from "./result.ts";

const config = ProviderConfigSchema.parse({
  id: "test",
  revision: 1,
  type: "openai-compatible",
  endpoint: "https://example.test/v1",
  model: "test",
  credential: { kind: "env", name: "TEST_KEY" },
  sendingScope: "conversation",
  capabilities: {
    streaming: "supported",
    structuredOutput: "supported",
    cancellation: "supported",
    imageInput: "unknown",
  },
});
const input: ProviderRequest = {
  config,
  purpose: "message",
  facts: [],
  messages: [
    {
      id: "m",
      role: "user",
      text: "hello",
      inputs: [],
      discussionId: null,
      content: [{ kind: "text", text: "hello", importMethod: "typed" }],
    },
  ],
};
it("transports the job suggestion schema and validates a complete question-only response", async () => {
  const result = {
    kind: "job-suggestions",
    text: "资料不足",
    items: [],
    questions: [{ id: "q", requirements: ["r"], text: "请补充个人实践依据" }],
  };
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      response(frame(JSON.stringify(result)) + frame(null, "stop") + "data: [DONE]\r\n\r\n"),
    );
  const events = await collect(compatibleProvider({ fetch: send, env: { TEST_KEY: "test" } }), {
    ...input,
    purpose: "job-suggestions",
    instruction: "岗位要求 r",
  });
  expect(events.at(-1)).toEqual({ type: "result", result });
  const body = send.mock.calls[0]?.[1]?.body;
  expect(body).toContain("job-suggestions");
  expect(body).toContain("self-assessment");
  expect(body).toContain("岗位要求 r");
});
function frame(content: string | null, finish: string | null = null) {
  return `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content }, finish_reason: finish }] })}\r\n\r\n`;
}
function response(text: string, split = 3) {
  const bytes = new TextEncoder().encode(text);
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += split) controller.enqueue(bytes.slice(i, i + split));
        controller.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}
async function collect(
  service: ReturnType<typeof compatibleProvider>,
  request = input,
  signal = new AbortController().signal,
) {
  const result = [];
  for await (const event of service.stream(request, signal)) result.push(event);
  return result;
}
it("sends actual ordered content and validates a full Unicode result after stop and DONE", async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      response(
        frame('{"kind":"message","text":"中文👩‍💻"}') + frame(null, "stop") + "data: [DONE]\r\n\r\n",
      ),
    );
  const result = await collect(
    compatibleProvider({ fetch: send, env: { TEST_KEY: "private-test-value" } }),
  );
  expect(result.at(-1)).toEqual({ type: "result", result: { kind: "message", text: "中文👩‍💻" } });
  const options = send.mock.calls[0]?.[1];
  expect(options?.redirect).toBe("error");
  if (typeof options?.body !== "string") throw new Error("Expected JSON body");
  const body = JSON.parse(options.body) as { messages: { content: unknown }[] };
  expect(body.messages[1]?.content).toEqual([{ type: "text", text: "hello" }]);
  expect(options.body).not.toContain("private-test-value");
});
it.each([
  frame('{"kind":"message","text":"a"}'),
  frame('{"kind":"message","text":"a"}') + "data: [DONE]\n\n",
  frame('{"kind":"message","text":"a"}', "length") + "data: [DONE]\n\n",
  frame('{"kind":"message"}', "stop") + "data: [DONE]\n\n",
  frame('{"kind":"message","text":"a"', "stop") + "data: [DONE]\n\n",
  "data: {invalid}\n\n",
])(
  "rejects interrupted, truncated or malformed streams without publishing results",
  async (text) => {
    const service = compatibleProvider({
      fetch: vi.fn<typeof fetch>().mockResolvedValue(response(text)),
      env: { TEST_KEY: "secret" },
    });
    const events: ProviderEvent[] = [];
    await expect(
      (async () => {
        for await (const event of service.stream(input, new AbortController().signal))
          events.push(event);
      })(),
    ).rejects.toMatchObject({ code: "invalid-result" });
    expect(events.some((event) => event.type === "result")).toBe(false);
  },
);
it.each([
  [401, "authentication"],
  [403, "authentication"],
  [429, "rate-limit"],
  [400, "unsupported-capability"],
  [500, "provider-error"],
])("classifies HTTP %i without leaking response errors", async (status, code) => {
  const service = compatibleProvider({
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("private-test-value", { status: Number(status) })),
    env: { TEST_KEY: "private-test-value" },
  });
  await expect(collect(service)).rejects.toMatchObject({ code });
  try {
    await collect(service);
  } catch (error) {
    expect(String(error)).not.toContain("private-test-value");
  }
});
it("blocks missing credentials and unknown/unsupported image capability before network access", async () => {
  const send = vi.fn<typeof fetch>();
  await expect(collect(compatibleProvider({ fetch: send, env: {} }))).rejects.toMatchObject({
    code: "authentication",
  });
  for (const imageInput of ["unknown", "unsupported"] as const) {
    await expect(
      collect(compatibleProvider({ fetch: send, env: { TEST_KEY: "secret" } }), {
        ...input,
        config: { ...config, capabilities: { ...config.capabilities, imageInput } },
        messages: [
          {
            ...input.messages[0]!,
            content: [{ kind: "image", asset: { id: "image", revision: 1 } }],
          },
        ],
      }),
    ).rejects.toMatchObject({ code: "unsupported-capability" });
  }
  expect(send).not.toHaveBeenCalled();
});
it("cancels the reader and publishes no late result", async () => {
  const controller = new AbortController();
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(new TextEncoder().encode(frame('{"kind":"message",')));
    },
    cancel,
  });
  const service = compatibleProvider({
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(body, { headers: { "content-type": "text/event-stream" } })),
    env: { TEST_KEY: "secret" },
  });
  const events = [];
  for await (const event of service.stream(input, controller.signal)) {
    events.push(event);
    controller.abort();
  }
  expect(events.map((event) => event.type)).toEqual(["delta"]);
  expect(cancel).toHaveBeenCalled();
});
it("checks the actual model independently from image support", async () => {
  const service = compatibleProvider({
    fetch: vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ choices: [{ message: { content: "OK" }, finish_reason: "stop" }] }),
      ),
    env: { TEST_KEY: "secret" },
  });
  expect(await service.probe(config, new AbortController().signal)).toEqual({ ok: true });
  expect(config.capabilities.imageInput).toBe("unknown");
});
it("fully validates structured output and rejects wrong purpose, extra fields and missing source references", () => {
  expect(() =>
    parseProviderResult(
      '{"kind":"profile-plan","text":"a","changes":[],"questions":[]}',
      "message",
    ),
  ).toThrow();
  expect(() =>
    parseProviderResult('{"kind":"message","text":"a","command":"quit"}', "message"),
  ).toThrow();
  expect(() =>
    parseProviderResult(
      '{"kind":"extraction","text":"a","transcriptions":[],"candidates":[{"id":"1"}],"questions":[]}',
      "extraction",
    ),
  ).toThrow();
  expect(new ProviderFailure("provider-error").message).toContain("脱敏");
});

it("transports and validates a JD requirement result with its classification and exact source", async () => {
  const result = {
    kind: "job-requirements",
    text: "待核对",
    items: [
      {
        id: "vue",
        category: "required",
        basis: "explicit",
        text: "Vue",
        reason: "JD 明示",
        citations: [
          { document: { kind: "job", id: "job", revision: 1 }, start: 0, end: 3, quote: "Vue" },
        ],
      },
    ],
    questions: [],
  };
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      response(frame(JSON.stringify(result)) + frame(null, "stop") + "data: [DONE]\n\n"),
    );
  const events = await collect(
    compatibleProvider({ fetch: send, env: { TEST_KEY: "test-secret" } }),
    {
      ...input,
      purpose: "job-requirements",
      instruction: "仅拆解当前已保存岗位 JD，推断不能冒充明示条件",
    },
  );
  expect(events.at(-1)).toEqual({ type: "result", result });
  expect(send.mock.calls[0]?.[1]?.body).toContain("job-requirements");
});
