import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vite-plus/test";
import {
  createProfileService,
  locateProfileTemplate,
  readProfileTemplate,
} from "../src/profiles/index.js";
import { LocalDataStore } from "../src/storage/index.js";

const firstTimestamp = "2026-09-02T00:00:00.000Z";
const secondTimestamp = "2026-09-02T01:00:00.000Z";
const profileMarkdown = `# 档案甲 / TypeScript 工程师

## 基本信息

- 姓名：档案甲

## 求职目标

- 目标岗位：TypeScript 工程师

## 核心优势

- TypeScript

## 工作经历

无

## 项目经历

无

## 技能

- TypeScript

## 教育经历

无

## 求职偏好

无

## 补充信息

无
`;

test("creates a versioned profile, reloads it after restart, and refreshes manual edits", async () => {
  const directory = await mkdtemp(join(tmpdir(), "daijob-profile-"));
  const store = new LocalDataStore(join(directory, ".daijob"), {
    now: () => new Date(firstTimestamp),
  });

  try {
    const manifest = await store.initialize();
    const profiles = createProfileService(store, {
      manifest,
      now: () => new Date(firstTimestamp),
      createId: () => "profile-1",
    });
    const created = await profiles.create({
      name: "档案甲",
      targetRole: "TypeScript 工程师",
      markdown: profileMarkdown,
    });

    expect(created.profile.markdownPath).toBe("profiles/profile-1/档案甲-TypeScript 工程师(1).md");
    expect(await readFile(created.absolutePath, "utf8")).toBe(profileMarkdown);
    expect((await store.readManifest()).currentProfileId).toBe("profile-1");

    const restarted = createProfileService(store, {
      manifest: await store.readManifest(),
      now: () => new Date(secondTimestamp),
    });
    expect(restarted.currentProfileId).toBe("profile-1");
    expect(await restarted.list()).toEqual([created.profile]);

    const manuallyEdited = profileMarkdown.replace("- TypeScript\n", "- TypeScript\n- Node.js\n");
    await writeFile(created.absolutePath, manuallyEdited, "utf8");
    const refreshed = await restarted.refresh();

    expect(refreshed.markdown).toBe(manuallyEdited);
    expect(refreshed.profile.updatedAt).toBe(secondTimestamp);
    expect(await restarted.readMarkdown("profile-1")).toBe(manuallyEdited);
    expect(await readFile(created.absolutePath, "utf8")).toBe(manuallyEdited);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("locates the root profile template from source and built CLI directories", async () => {
  const sourcePath = await locateProfileTemplate({
    startDirectory: fileURLToPath(new URL("../src/profiles", import.meta.url)),
  });
  const builtPath = await locateProfileTemplate({
    startDirectory: fileURLToPath(new URL("../dist", import.meta.url)),
  });
  const template = await readProfileTemplate({
    startDirectory: fileURLToPath(new URL("../dist", import.meta.url)),
  });

  expect(sourcePath).toBe(builtPath);
  for (const heading of [
    "## 基本信息",
    "## 求职目标",
    "## 核心优势",
    "## 工作经历",
    "## 项目经历",
    "## 技能",
    "## 教育经历",
    "## 求职偏好",
    "## 补充信息",
  ]) {
    expect(template).toContain(heading);
  }
});
