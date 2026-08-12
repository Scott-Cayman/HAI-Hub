import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const VERSION = "v1";

function encryptionKey(): Buffer {
  const configured = process.env.AGENTHUB_SECRET_ENCRYPTION_KEY?.trim();
  if (!configured) throw new Error("AGENTHUB_SECRET_ENCRYPTION_KEY 未配置，不能安全保存 API 密钥");
  const decoded = Buffer.from(configured, "base64");
  if (decoded.length === 32) return decoded;
  return createHash("sha256").update(configured, "utf8").digest();
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(":");
}

export function decryptSecret(payload: string | null): string | null {
  if (!payload) return null;
  const [version, ivValue, tagValue, encryptedValue] = payload.split(":");
  if (version !== VERSION || !ivValue || !tagValue || !encryptedValue) throw new Error("API 密钥密文格式无效");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivValue, "base64url"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encryptedValue, "base64url")), decipher.final()]).toString("utf8");
}

export function secretHint(value: string): string {
  const visible = value.slice(-4);
  return visible ? `••••${visible}` : "已配置";
}
