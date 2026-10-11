import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Asset } from "../sources/assets.ts";
import type { ProfileStore } from "../profile/store.ts";

export type EvidenceLocation = {
  label: string;
  revision: number;
  text: string;
  start: number;
  end: number;
  quote: string;
  image?: Asset;
  images?: Asset[];
};
/** Explicit user action only. Open a verified managed copy, never the original untrusted path. */
export async function openEvidenceImage(store: ProfileStore, asset: Asset): Promise<void> {
  const stored = store.getAsset(asset.id, asset.revision);
  if (!stored) throw new Error("图片来源不存在");
  const data = store.readImage(stored.id);
  const folder = join(dirname(store.filename), "image-previews");
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${stored.sha256}.${stored.mediaType.split("/")[1]}`);
  writeFileSync(path, data);
  const command =
    process.platform === "win32"
      ? "rundll32.exe"
      : process.platform === "darwin"
        ? "open"
        : "xdg-open";
  const args = process.platform === "win32" ? ["url.dll,FileProtocolHandler", path] : [path];
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { shell: false, windowsHide: true, stdio: "ignore" });
    child.once("error", () => reject(new Error("无法打开图片，请检查系统图片查看器")));
    child.once("exit", (code) =>
      code === 0 ? resolve() : reject(new Error("图片查看器打开失败")),
    );
  });
}
