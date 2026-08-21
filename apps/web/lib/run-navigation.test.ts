import { describe, expect, it } from "vitest";
import { isActiveRunStatus, projectEntryHref, runStatusLabel } from "./run-navigation";

describe("project run navigation", () => {
  it("opens the exact persisted run instead of returning an executing project to its editor", () => {
    expect(projectEntryHref("project-1", "run-1")).toBe("/projects/project-1/workspace?run=run-1");
    expect(projectEntryHref("project-1", null)).toBe("/projects/project-1/workflow");
  });

  it.each(["queued", "running", "pausing", "paused", "waiting_human"])("treats %s as an active recoverable run", (status) => {
    expect(isActiveRunStatus(status)).toBe(true);
  });

  it("allows a new run only after the previous run has reached a terminal status", () => {
    expect(isActiveRunStatus("completed")).toBe(false);
    expect(isActiveRunStatus("failed")).toBe(false);
    expect(isActiveRunStatus("canceled")).toBe(false);
    expect(runStatusLabel("waiting_human")).toBe("等你确认");
  });
});
