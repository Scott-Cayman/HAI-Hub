import { describe, expect, it } from "vitest";
import { parseHireDragPayload, serializeHireDragPayload } from "./hire-drag";

describe("employee hire drag payload", () => {
  it("round-trips employee and human payloads", () => {
    expect(parseHireDragPayload(serializeHireDragPayload({ kind: "employee", employeeId: "20000000-0000-4000-8000-000000000009" }))).toEqual({ kind: "employee", employeeId: "20000000-0000-4000-8000-000000000009" });
    expect(parseHireDragPayload(serializeHireDragPayload({ kind: "human" }))).toEqual({ kind: "human" });
  });

  it("supports the legacy plain employee id fallback and rejects unrelated text", () => {
    expect(parseHireDragPayload("20000000-0000-4000-8000-000000000009")).toEqual({ kind: "employee", employeeId: "20000000-0000-4000-8000-000000000009" });
    expect(parseHireDragPayload("ordinary text")).toBeNull();
  });
});
