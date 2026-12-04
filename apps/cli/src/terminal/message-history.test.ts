import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "@daijob/core";
import { recordMessage, emptyMessageHistory } from "./message.ts";
const directories: string[] = [];
const stores: ProfileStore[] = [];
function directory() {
  const value = mkdtempSync(join(tmpdir(), "daijob-session-"));
  directories.push(value);
  return value;
}
function open(path: string) {
  const store = new ProfileStore(path);
  stores.push(store);
  return store;
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true });
});

it("keeps history bounded, consecutive deduped, excludes empty inputs; explicit clearing persists without clearing messages", () => {
  let history = emptyMessageHistory();
  for (let i = 0; i < 120; i++) history = recordMessage(history, `消息${i}`);
  history = recordMessage(history, "消息119");
  history = recordMessage(history, "  ");
  expect(history.entries).toHaveLength(100);
  const store = open(directory());
  const session = store.openGeneralSession();
  const saved = store.saveSession({ ...session, history: history.entries });
  store.saveSession({ ...saved, history: [], discussionHistories: {} });
  expect(store.openGeneralSession().history).toEqual([]);
  expect(() => store.saveSession({ ...saved, history: ["", "x"] })).toThrow();
});
