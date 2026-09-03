import { expect, test } from "vite-plus/test";
import { completeSlashCommand } from "../src/tui/slash-completion.js";

test("completes unique slash commands and lists ambiguous candidates", () => {
  expect(completeSlashCommand("/exp")).toEqual({
    value: "/export ",
    candidates: ["/export"],
  });
  expect(completeSlashCommand("/a")).toEqual({
    value: "/a",
    candidates: ["/add", "/agent"],
  });
  expect(completeSlashCommand("/unknown")).toEqual({ value: "/unknown", candidates: [] });
  expect(completeSlashCommand("normal input")).toBeUndefined();
  expect(completeSlashCommand("/job has arguments")).toBeUndefined();
});
