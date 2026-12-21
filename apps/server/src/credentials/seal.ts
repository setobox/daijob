import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";

const SealedEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("sealed"),
    iv: z.string(),
    tag: z.string(),
    data: z.string(),
  }),
  z.object({
    kind: z.literal("env"),
    name: z.string().regex(/^[A-Z_][A-Z0-9_]*$/),
  }),
  z.object({
    kind: z.literal("none"),
  }),
]);

const VaultSchema = z.record(z.string(), SealedEntrySchema);
type Vault = z.infer<typeof VaultSchema>;
export type StoredCredential =
  | { kind: "sealed"; secret: string }
  | { kind: "env"; name: string }
  | { kind: "none" };

function safeWrite(file: string, content: string | Buffer) {
  const temp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(temp, content, { mode: 0o600 });
  renameSync(temp, file);
  try {
    chmodSync(file, 0o600);
  } catch {
    // Windows 文件系统忽略 POSIX chmod
  }
}

/**
 * 本机密钥密封存储（AES-256-GCM）：
 * 主密钥与密文保存在同一数据目录，迁移工作区时应排除这两个文件。
 */
export class SecretVault {
  private readonly keyPath: string;
  private readonly vaultPath: string;

  constructor(private readonly dataDir: string) {
    this.keyPath = resolve(dataDir, ".seal-key");
    this.vaultPath = resolve(dataDir, "secrets.enc");
  }

  private masterKey(): Buffer {
    if (existsSync(this.keyPath)) {
      const raw = readFileSync(this.keyPath, "utf8").trim();
      const key = Buffer.from(raw, "hex");
      if (key.length === 32) return key;
    }
    const created = randomBytes(32);
    mkdirSync(this.dataDir, { recursive: true });
    safeWrite(this.keyPath, created.toString("hex"));
    return created;
  }

  private readVault(): Vault {
    if (!existsSync(this.vaultPath)) return {};
    try {
      const parsed = VaultSchema.safeParse(JSON.parse(readFileSync(this.vaultPath, "utf8")));
      return parsed.success ? parsed.data : {};
    } catch {
      return {};
    }
  }

  private writeVault(vault: Vault) {
    mkdirSync(this.dataDir, { recursive: true });
    safeWrite(this.vaultPath, JSON.stringify(vault, null, 2));
  }

  set(providerId: string, credential: StoredCredential) {
    const vault = this.readVault();
    if (credential.kind === "sealed") {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", this.masterKey(), iv);
      const encrypted = Buffer.concat([cipher.update(credential.secret, "utf8"), cipher.final()]);
      vault[providerId] = {
        kind: "sealed",
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        data: encrypted.toString("base64"),
      };
    } else if (credential.kind === "env") {
      vault[providerId] = { kind: "env", name: credential.name };
    } else {
      vault[providerId] = { kind: "none" };
    }
    this.writeVault(vault);
  }

  remove(providerId: string) {
    const vault = this.readVault();
    if (!(providerId in vault)) return;
    delete vault[providerId];
    this.writeVault(vault);
  }

  listIds(): string[] {
    return Object.keys(this.readVault());
  }

  summary(providerId: string): {
    kind: "none" | "sealed" | "env";
    envName?: string;
    hasKey: boolean;
  } {
    const entry = this.readVault()[providerId];
    if (!entry) return { kind: "none", hasKey: false };
    if (entry.kind === "sealed") return { kind: "sealed", hasKey: true };
    if (entry.kind === "env") {
      return {
        kind: "env",
        envName: entry.name,
        hasKey: Boolean(process.env[entry.name]?.trim()),
      };
    }
    return { kind: "none", hasKey: true };
  }

  resolveSecret(providerId: string): string | undefined {
    const entry = this.readVault()[providerId];
    if (!entry || entry.kind === "none") return undefined;
    if (entry.kind === "env") return process.env[entry.name]?.trim() || undefined;
    try {
      const decipher = createDecipheriv(
        "aes-256-gcm",
        this.masterKey(),
        Buffer.from(entry.iv, "base64"),
      );
      decipher.setAuthTag(Buffer.from(entry.tag, "base64"));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(entry.data, "base64")),
        decipher.final(),
      ]);
      return decrypted.toString("utf8");
    } catch {
      return undefined;
    }
  }
}
