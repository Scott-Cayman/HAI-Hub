import { afterEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, secretHint } from "./secrets";

const previousKey = process.env.AGENTHUB_SECRET_ENCRYPTION_KEY;

afterEach(() => {
  if (previousKey === undefined) delete process.env.AGENTHUB_SECRET_ENCRYPTION_KEY;
  else process.env.AGENTHUB_SECRET_ENCRYPTION_KEY = previousKey;
});

describe("API credential encryption", () => {
  it("encrypts with random IV and decrypts without exposing plaintext", () => {
    process.env.AGENTHUB_SECRET_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    const first = encryptSecret("sk-example-secret-1234");
    const second = encryptSecret("sk-example-secret-1234");
    expect(first).not.toContain("example-secret");
    expect(first).not.toBe(second);
    expect(decryptSecret(first)).toBe("sk-example-secret-1234");
    expect(secretHint("sk-example-secret-1234")).toBe("••••1234");
  });

  it("requires a server-side encryption key", () => {
    delete process.env.AGENTHUB_SECRET_ENCRYPTION_KEY;
    expect(() => encryptSecret("secret")).toThrow("AGENTHUB_SECRET_ENCRYPTION_KEY");
  });
});
