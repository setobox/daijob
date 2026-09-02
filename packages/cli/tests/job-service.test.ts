import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createJobService, formatJobSummary } from "../src/jobs/index.js";
import { LocalDataStore } from "../src/storage/index.js";

const timestamp = "2026-09-02T00:00:00.000Z";
const analysis = {
  company: "示例科技",
  role: "TypeScript 工程师",
  techStack: ["TypeScript", "Node.js"],
  responsibilities: ["建设 CLI 工具"],
  requirements: ["三年工程经验"],
};

test("persists an exact jd.md and reloads structured Job context", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-"));
  const store = new LocalDataStore(join(directory, ".daijob"), {
    now: () => new Date(timestamp),
  });
  try {
    await store.initialize();
    const jobs = createJobService(store, {
      now: () => new Date(timestamp),
      createId: () => "job-1",
    });
    const created = await jobs.create({
      profileId: "profile-1",
      jdMarkdown: "# TypeScript 工程师\r\n负责 CLI 开发",
      analysis,
    });

    expect(created.job.jdPath).toBe("jobs/job-1/jd.md");
    expect(await readFile(created.absolutePath, "utf8")).toBe(
      "# TypeScript 工程师\n负责 CLI 开发\n",
    );
    expect(formatJobSummary(created.job)).toContain("示例科技 / TypeScript 工程师");
    expect(formatJobSummary(created.job)).toContain("TypeScript、Node.js");

    const restarted = createJobService(store);
    expect(await restarted.list()).toEqual([created.job]);
    expect(await restarted.readContext("job-1")).toContain("职责：建设 CLI 工具");
    expect(await restarted.readContext("job-1")).toContain("原始 JD：");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("never overwrites an existing Job directory when an id is reused", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-job-version-"));
  const store = new LocalDataStore(join(directory, ".daijob"));
  try {
    await store.initialize();
    const jobs = createJobService(store, { createId: () => "job-fixed" });
    const first = await jobs.create({ profileId: "profile-1", jdMarkdown: "first", analysis });

    await expect(
      jobs.create({ profileId: "profile-1", jdMarkdown: "second", analysis }),
    ).rejects.toMatchObject({ code: "file-exists" });
    expect(await readFile(first.absolutePath, "utf8")).toBe("first\n");

    await jobs.remove("job-fixed");
    await expect(access(first.absolutePath)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
