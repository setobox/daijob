import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { openEvidenceImage } from "./evidence.ts";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));
let directory: string;
let store: ProfileStore;
const bytes = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "daijob-evidence-"));
  store = new ProfileStore(directory);
  vi.mocked(spawn).mockReset();
});
afterEach(() => {
  store.close();
  rmSync(directory, { recursive: true, force: true });
});
function fixture() {
  const path = join(directory, "original & $image.gif");
  writeFileSync(path, bytes);
  const asset = store.prepareImage(path);
  store.saveImports([{ kind: "image", asset }]);
  rmSync(path);
  return asset;
}
function child() {
  const process = new EventEmitter();
  vi.mocked(spawn).mockReturnValue(process as ReturnType<typeof spawn>);
  return process;
}
it("opens a validated managed copy through arguments, without a shell or original path", async () => {
  const asset = fixture();
  const process = child();
  const opening = openEvidenceImage(store, asset);
  const args = vi.mocked(spawn).mock.calls[0]!;
  expect(args[2]).toEqual({ shell: false, windowsHide: true, stdio: "ignore" });
  const path = join(directory, "image-previews", `${asset.sha256}.gif`);
  expect(args[1]).toContain(path);
  expect(readFileSync(path)).toEqual(bytes);
  process.emit("exit", 0);
  await expect(opening).resolves.toBeUndefined();
});
it.each(["error", "exit"])("reports system opener %s", async (event) => {
  const asset = fixture();
  const process = child();
  const opening = openEvidenceImage(store, asset);
  const result = expect(opening).rejects.toThrow(/打开/);
  if (event === "error") process.emit("error", new Error("ENOENT"));
  else process.emit("exit", 1);
  await result;
});
it("rejects a corrupted managed image before spawning the viewer", async () => {
  const asset = fixture();
  writeFileSync(join(directory, "attachments", asset.sha256), "corrupted");
  await expect(openEvidenceImage(store, asset)).rejects.toThrow("损坏");
  expect(spawn).not.toHaveBeenCalled();
});
