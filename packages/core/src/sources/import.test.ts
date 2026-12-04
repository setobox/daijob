import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it } from "vite-plus/test";
import { ProfileStore } from "../profile/store.ts";
import { importFiles, parsePaths } from "./import.ts";
import { SourceSchema } from "./contracts.ts";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6S8AAAAASUVORK5CYII=",
  "base64",
);
it("rolls back recognized source batches on an invalid asset without writing facts", () => {
  const { store } = fixture();
  const valid = SourceSchema.parse({
    id: "new-source",
    revision: 1,
    kind: "source",
    origin: { kind: "paste" },
    text: "熟悉 Vue",
  });
  const invalid = SourceSchema.parse({
    id: "bad-source",
    revision: 1,
    kind: "source",
    origin: { kind: "image-transcription", asset: { id: "missing", revision: 1 } },
    text: "文字",
  });
  expect(() => store.saveExtractionSources([valid, invalid])).toThrow("图片来源无效");
  expect(store.getSource(valid.id)).toBeUndefined();
  expect(store.listFacts()).toEqual([]);
  store.saveExtractionSources([valid]);
  store.saveExtractionSources([valid]);
  expect(store.getSource(valid.id)).toEqual(valid);
});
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
it("parses Chinese, spaces, quoted Windows/Linux paths and literal shell-like names without executing them", () => {
  expect(parsePaths("\"D:\\中文 空格\\a.png\" '/mnt/c/图片 b.jpg'")).toEqual([
    "D:\\中文 空格\\a.png",
    "/mnt/c/图片 b.jpg",
  ]);
  expect(parsePaths('"$(touch marker).png"')).toEqual(["$(touch marker).png"]);
  expect(() => parsePaths('"unclosed')).toThrow("引号");
});

it.each(["empty", "encoding", "pdf", "docx", "fake", "missing", "directory"])(
  "rejects %s with no partial provenance or facts",
  (type) => {
    const { path, store } = fixture();
    const good = join(path, "ok.txt");
    writeFileSync(good, "好文本");
    const bad =
      type === "directory"
        ? path
        : join(
            path,
            `bad.${type === "fake" ? "png" : type === "pdf" || type === "docx" ? type : "txt"}`,
          );
    if (type !== "missing" && type !== "directory")
      writeFileSync(
        bad,
        type === "encoding"
          ? Buffer.from([255, 254, 65, 0])
          : type === "empty"
            ? ""
            : "not an image",
      );
    expect(() => importFiles(store, [good, bad])).toThrow();
    expect(store.listFacts()).toEqual([]);
    const db = new DatabaseSync(store.filename);
    expect(db.prepare("SELECT COUNT(*) AS n FROM source_revisions").get()?.n).toBe(0);
    db.close();
  },
);
it("rolls back provenance writes if attachment DB insertion fails, leaving original files unchanged", () => {
  const { path, store } = fixture();
  const text = join(path, "t.txt");
  const image = join(path, "i.png");
  writeFileSync(text, "text");
  writeFileSync(image, png);
  const db = new DatabaseSync(store.filename);
  db.exec(
    "CREATE TRIGGER reject_asset BEFORE INSERT ON assets BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
  );
  expect(() => importFiles(store, [text, image])).toThrow("test failure");
  expect(db.prepare("SELECT COUNT(*) AS n FROM source_revisions").get()?.n).toBe(0);
  db.close();
  expect(readFileSync(image)).toEqual(png);
});
it("migrates legacy text-only messages without changing sources or inventing image coordinates", () => {
  const { store } = fixture();
  const session = store.openGeneralSession();
  const saved = store.saveSession({
    ...session,
    messages: [{ id: "old", role: "user", text: "旧消息", inputs: [], discussionId: null }],
  });
  expect(saved.messages[0]?.content).toEqual([
    { kind: "text", text: "旧消息", importMethod: "typed" },
  ]);
  expect(
    SourceSchema.parse({
      id: "s",
      revision: 1,
      kind: "source",
      text: "识别文本",
      origin: { kind: "image-transcription", asset: { id: "a", revision: 1 } },
    }).origin.kind,
  ).toBe("image-transcription");
});
