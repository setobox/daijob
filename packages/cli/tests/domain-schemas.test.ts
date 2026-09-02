import { expect, test } from "vite-plus/test";
import {
  manifestSchema,
  pendingInteractionSchema,
  profileRecordSchema,
  sessionRecordSchema,
} from "../src/domain/index.js";

const timestamp = "2026-09-02T00:00:00.000Z";

test("parses a complete persisted session", () => {
  const session = sessionRecordSchema.parse({
    id: "session-1",
    kind: "job",
    title: "Example / TypeScript Engineer",
    profileId: "profile-1",
    jobId: "job-1",
    createdAt: timestamp,
    updatedAt: timestamp,
    turns: [
      {
        id: "turn-1",
        role: "user",
        content: "请分析这份 JD。",
        status: "completed",
        createdAt: timestamp,
      },
    ],
    contents: [
      {
        id: "content-1",
        kind: "jd",
        title: "岗位描述",
        markdown: "# JD",
        createdAt: timestamp,
        sourceTurnId: "turn-1",
      },
    ],
    toolInvocations: [
      {
        toolCallId: "tool-call-1",
        toolId: "job.create",
        status: "completed",
        input: { jd: "JD text" },
        output: { jobId: "job-1" },
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ],
  });

  expect(session.kind).toBe("job");
  expect(session.contents[0]?.kind).toBe("jd");
  expect(session.toolInvocations[0]?.status).toBe("completed");
});

test("keeps pending interactions as a discriminated union", () => {
  const interaction = pendingInteractionSchema.parse({
    id: "interaction-1",
    toolCallId: "tool-call-1",
    kind: "multi-select",
    title: "选择导出内容",
    message: "请选择要保存的内容。",
    createdAt: timestamp,
    options: [
      { id: "jd", label: "JD" },
      { id: "introduction", label: "自我介绍" },
    ],
    initialOptionIds: ["jd"],
  });

  expect(interaction.kind).toBe("multi-select");
  if (interaction.kind !== "multi-select") {
    throw new Error("Expected a multi-select interaction.");
  }
  expect(interaction.options).toHaveLength(2);
});

test("rejects unknown persisted fields", () => {
  const result = manifestSchema.safeParse({
    schemaVersion: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    unexpected: true,
  });

  expect(result.success).toBe(false);
});

test("rejects persisted file paths outside the data directory", () => {
  const baseProfile = {
    id: "profile-1",
    name: "示例用户",
    targetRole: "TypeScript Engineer",
    createdAt: timestamp,
    updatedAt: timestamp,
  };

  expect(
    profileRecordSchema.safeParse({ ...baseProfile, markdownPath: "../resume.md" }).success,
  ).toBe(false);
  expect(
    profileRecordSchema.safeParse({ ...baseProfile, markdownPath: "C:\\resume.md" }).success,
  ).toBe(false);
  expect(
    profileRecordSchema.safeParse({
      ...baseProfile,
      markdownPath: "profiles/profile-1/resume.md",
    }).success,
  ).toBe(true);
});
