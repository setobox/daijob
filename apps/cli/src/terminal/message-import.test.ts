import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "@daijob/core";
import { importFiles } from "@daijob/core";
import {
  attachImports,
  emptyMessage,
  insertMessage,
  messageContent,
  messageText,
  messageView,
} from "./message.ts";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
  "base64",
);
const paths: string[] = [];
const stores: ProfileStore[] = [];
function fixture() {
  const path = mkdtempSync(join(tmpdir(), "daijob-import-"));
  paths.push(path);
  const store = new ProfileStore(path);
  stores.push(store);
  return { path, store };
}
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});
it("preserves original UTF-8 text, source filename, ordered text/image blocks and managed bytes after source removal and reopen", () => {
  const { path, store } = fixture();
  const text = "\uFEFF原始\r\n文本\t/quit";
  const txt = join(path, "中文 文件.md");
  const image = join(path, "图片 空格.png");
  writeFileSync(txt, text);
  writeFileSync(image, png);
  const imported = importFiles(store, [txt, image, image]);
  const draft = insertMessage(attachImports(insertMessage(emptyMessage(), "前"), imported), "后");
  expect(messageText(draft)).toBe(`前${text}[Image #2][Image #3]后`);
  expect(messageView(draft).text).not.toContain("\r");
  const content = messageContent(draft);
  expect(content.map((part) => part.kind)).toEqual(["text", "text", "image", "image", "text"]);
  expect(imported[0]).toMatchObject({
    source: { text, origin: { filename: "中文 文件.md", format: "markdown" } },
  });
  const session = store.openGeneralSession();
  store.saveSession({
    ...session,
    messages: [
      {
        id: "message",
        role: "user",
        text: messageText(draft),
        content,
        inputs: [],
        discussionId: null,
      },
    ],
  });
  rmSync(txt);
  rmSync(image);
  const reopened = new ProfileStore(path);
  stores.push(reopened);
  const saved = reopened.openGeneralSession().messages[0]!;
  expect(saved.content).toEqual(content);
  const asset = saved.content.find((part) => part.kind === "image");
  if (asset?.kind !== "image") throw new Error("fixture asset missing");
  expect(reopened.readImage(asset.asset.id)).toEqual(png);
  const metadata = reopened.getAsset(asset.asset.id)!;
  writeFileSync(join(path, "attachments", metadata.sha256), "corrupt");
  expect(() => reopened.readImage(asset.asset.id)).toThrow("损坏");
});
