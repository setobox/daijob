import { gzipSync, gunzipSync } from "node:zlib";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { z } from "zod";
import {
  Store,
  Entries,
  Resumes,
  DomainError,
  entrySchema,
  entryRevisionSchema,
  entryDraftSchema,
  resumeSchema,
  resumeRevisionSchema,
  proposalSchema,
  exportSchema,
  evaluationSchema,
  importSchema,
  agentSessionSchema,
  taskSchema,
  scratchSchema,
  chunkEntry,
} from "@daijob/core";
const schemas: Record<string, z.ZodType> = {
  entry: entrySchema,
  "entry-revision": entryRevisionSchema,
  "entry-draft": entryDraftSchema,
  resume: resumeSchema,
  "resume-revision": resumeRevisionSchema,
  proposal: proposalSchema,
  export: exportSchema,
  evaluation: evaluationSchema,
  import: importSchema,
  "agent-session": agentSessionSchema,
  task: taskSchema,
  scratch: scratchSchema,
};
const archiveSchema = z.strictObject({
  format: z.literal("daijob-workspace-v1"),
  records: z
    .array(z.strictObject({ kind: z.string(), id: z.string(), data: z.unknown() }))
    .max(100000),
  files: z
    .array(
      z.strictObject({
        kind: z.enum(["attachments", "exports"]),
        name: z.string().regex(/^[a-f0-9-]{36}(?:\.pdf)?$/u),
        sha256: z.string().length(64),
        base64: z.string(),
      }),
    )
    .max(10000),
});
const hash = (buffer: Buffer) => createHash("sha256").update(buffer).digest("hex");
export async function createBackup(store: Store, dir: string) {
  const rows = z
    .array(z.object({ kind: z.string(), id: z.string(), data: z.string() }))
    .parse(
      store.db
        .prepare("SELECT kind,id,data FROM records WHERE kind!='settings' ORDER BY rowid")
        .all(),
    );
  const records = rows
    .filter((r) => schemas[r.kind])
    .map((r) => ({ kind: r.kind, id: r.id, data: schemas[r.kind]!.parse(JSON.parse(r.data)) }));
  const files: { kind: "attachments" | "exports"; name: string; sha256: string; base64: string }[] =
    [];
  for (const record of records) {
    if (record.kind !== "import" && record.kind !== "export") continue;
    const kind = record.kind === "import" ? "attachments" : "exports";
    const name = record.kind === "import" ? record.id : exportSchema.parse(record.data).fileName;
    let buffer: Buffer;
    try {
      buffer = await readFile(join(dir, kind, name));
    } catch {
      if (record.kind === "import") continue;
      throw new DomainError("导出文件缺失，备份未完成。");
    }
    files.push({ kind, name, sha256: hash(buffer), base64: buffer.toString("base64") });
  }
  const encoded = Buffer.from(JSON.stringify({ format: "daijob-workspace-v1", records, files }));
  if (encoded.length > 100 * 1024 * 1024)
    throw new DomainError("备份超过 100 MiB，请关闭服务后复制完整数据目录。");
  return gzipSync(encoded);
}
export async function restoreBackup(input: Buffer, currentDir: string) {
  let value: z.infer<typeof archiveSchema>;
  try {
    value = archiveSchema.parse(
      JSON.parse(gunzipSync(input, { maxOutputLength: 100 * 1024 * 1024 }).toString("utf8")),
    );
  } catch {
    throw new DomainError("备份格式无效、损坏或超过 100 MiB。");
  }
  const seen = new Set<string>();
  for (const r of value.records) {
    if (!schemas[r.kind]) throw new DomainError("备份包含未知记录类型。");
    schemas[r.kind]!.parse(r.data);
    const key = `${r.kind}:${r.id}`;
    if (seen.has(key)) throw new DomainError("备份包含重复记录。");
    seen.add(key);
    const obj = r.data as Record<string, unknown>;
    if ((obj.id ?? obj.entryId) !== r.id) throw new DomainError("备份记录标识不匹配。");
  }
  const files = value.files.map((file) => {
    const buffer = Buffer.from(file.base64, "base64");
    if (hash(buffer) !== file.sha256) throw new DomainError("备份文件校验失败。");
    return { file, buffer };
  });
  const directory = join(dirname(currentDir), `daijob-restored-${randomUUID()}`);
  await mkdir(directory, { recursive: false });
  let restored: Store | undefined;
  try {
    restored = new Store(join(directory, "workspace.sqlite"));
    const target = restored;
    target.transaction(() => {
      for (const r of value.records) target.put(r.kind, r.id, r.data);
      const entries = new Entries(target);
      const resumes = new Resumes(target, entries);
      for (const e of entries.list(true)) {
        if (e.revision.entryId !== e.id) throw new DomainError("资料引用损坏。");
        if (!e.archived) {
          const rev = e.revision;
          target.replacePassages(e.id, chunkEntry(rev));
        }
      }
      for (const r of resumes.list())
        for (const b of r.revision.content.blocks)
          if (entries.revision(b.revisionId).entryId !== b.entryId)
            throw new DomainError("简历引用损坏。");
    });
    for (const { file, buffer } of files) {
      await mkdir(join(directory, file.kind), { recursive: true });
      await writeFile(join(directory, file.kind, file.name), buffer, { flag: "wx" });
    }
    for (const snapshot of target.list("export", exportSchema))
      if (!files.some((x) => x.file.kind === "exports" && x.file.name === snapshot.fileName))
        throw new DomainError("备份缺少导出文件。");
    restored.close();
    restored = undefined;
    return {
      directory,
      message:
        "备份已验证并恢复到独立目录。停止当前服务后，将 DAIJOB_DATA_DIR 指向此目录再启动。模型凭据需重新配置。",
    };
  } catch (error) {
    restored?.close();
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}
