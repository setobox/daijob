import { test, expect } from "vite-plus/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store, Entries, defaults, SettingsService } from "@daijob/core";
import { createBackup, restoreBackup } from "../src/backup.js";
test("backup restores versions and drafts to a new directory without credentials", async () => {
  const root = await mkdtemp(join(tmpdir(), "daijob-backup-"));
  const dir = join(root, "original");
  const store = new Store(join(dir, "workspace.sqlite"));
  try {
    const entries = new Entries(store);
    const entry = entries.create({ kind: "work", title: "脱敏公司", body: "接口开发" });
    entries.saveDraft(entry.id, {
      baseRevisionId: entry.revisionId,
      content: { ...entry.revision.content, body: "未提交的草稿" },
    });
    new SettingsService(store).save({
      ...defaults,
      chat: { ...defaults.chat, apiKey: "SECRET-NOT-IN-BACKUP" },
    });
    const backup = await createBackup(store, dir);
    const result = await restoreBackup(backup, dir);
    expect(result.directory).not.toBe(dir);
    const restored = new Store(join(result.directory, "workspace.sqlite"));
    try {
      expect(new Entries(restored).get(entry.id).draft?.content.body).toBe("未提交的草稿");
      expect(new SettingsService(restored).public().chat.hasKey).toBe(false);
    } finally {
      restored.close();
    }
    await expect(restoreBackup(Buffer.from("bad"), dir)).rejects.toThrow("备份格式");
    expect(entries.get(entry.id).revisionId).toBe(entry.revisionId);
  } finally {
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
