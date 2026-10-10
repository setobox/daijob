import { expect, it } from "vite-plus/test";
import { advanceDemo, cancelDemo, createDemo, demoChunks } from "./demo.ts";
it("completes the simulated task through the task lifecycle", () => {
  let demo = createDemo();
  for (let i = 0; i < demoChunks.length + 2; i++) demo = advanceDemo(demo);
  expect(demo.task.state.status).toBe("succeeded");
  expect(demo.text).toBe(demoChunks.join(""));
  expect(advanceDemo(demo)).toEqual(demo);
});
it("ignores late progress after cancellation and starts with a new identity", () => {
  const demo = cancelDemo(advanceDemo(advanceDemo(createDemo())));
  expect(demo.task.state.status).toBe("cancelled");
  expect(advanceDemo(demo)).toEqual(demo);
  expect(createDemo().task.attemptId).not.toBe(demo.task.attemptId);
});
