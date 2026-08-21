export const HIRE_DRAG_MIME = "application/x-agenthub-hire";

export type HireDragPayload = { kind: "employee"; employeeId: string } | { kind: "human" };

export function serializeHireDragPayload(payload: HireDragPayload) {
  return JSON.stringify(payload);
}

export function parseHireDragPayload(value: string | null | undefined): HireDragPayload | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<HireDragPayload>;
    if (parsed.kind === "human") return { kind: "human" };
    if (parsed.kind === "employee" && typeof parsed.employeeId === "string" && parsed.employeeId.trim()) return { kind: "employee", employeeId: parsed.employeeId };
  } catch {
    if (/^[0-9a-f-]{20,}$/i.test(value)) return { kind: "employee", employeeId: value };
  }
  return null;
}
