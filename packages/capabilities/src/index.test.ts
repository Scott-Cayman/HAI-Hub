import { describe, expect, it } from "vitest";
import type { ObjectStorageAdapter } from "@agenthub/storage";
import {
  CapabilityRegistry,
  ImageGenerationCapability,
  StructuredOutputCapability,
  type CapabilityContext
} from "./index";

const context: CapabilityContext = {
  projectId: "11111111-1111-4111-8111-111111111111",
  runId: "22222222-2222-4222-8222-222222222222",
  nodeRunId: "33333333-3333-4333-8333-333333333333",
  runtimeMode: "mock"
};

class MemoryStorage implements ObjectStorageAdapter {
  readonly values = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(input: { key: string; bytes: Uint8Array; contentType: string }) {
    this.values.set(input.key, { bytes: input.bytes, contentType: input.contentType });
    return { storageKey: input.key, size: input.bytes.byteLength };
  }
  async get(key: string) {
    const value = this.values.get(key);
    if (!value) throw new Error("missing");
    return value;
  }
  async exists(key: string) {
    return this.values.has(key);
  }
}

describe("capability registry", () => {
  it("registers and executes capability adapters by stable key", async () => {
    const registry = new CapabilityRegistry([new StructuredOutputCapability()]);
    expect(registry.keys()).toEqual(["structured_output"]);
    const result = await registry.execute("structured_output", context, { title: "成果" });
    expect(result).toEqual({ content: { title: "成果" }, isMock: false });
  });

  it("rejects duplicate and unknown executors", async () => {
    expect(() => new CapabilityRegistry([
      new StructuredOutputCapability(),
      new StructuredOutputCapability()
    ])).toThrow("能力重复注册");
    await expect(new CapabilityRegistry().execute("missing", context, {})).rejects.toThrow("未注册");
  });

  it("writes a clearly labeled mock image through object storage", async () => {
    const storage = new MemoryStorage();
    const registry = new CapabilityRegistry([new ImageGenerationCapability(storage)]);
    const result = await registry.execute("image_generation", context, {
      prompt: "三台机器人在真实剧场舞台上共同完成一场温暖的话剧演出",
      title: "机器人话剧视觉 V1"
    });
    expect(result.isMock).toBe(true);
    expect(result.mimeType).toBe("image/svg+xml");
    expect(await storage.exists(result.storageKey!)).toBe(true);
    const stored = await storage.get(result.storageKey!);
    expect(new TextDecoder().decode(stored.bytes)).toContain("MOCK VISUAL ARTIFACT");
  });
});
