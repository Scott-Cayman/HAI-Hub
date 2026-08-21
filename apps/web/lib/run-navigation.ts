import type { RunStatus } from "@/lib/types";

const activeRunStatuses = new Set<RunStatus>(["queued", "running", "pausing", "paused", "waiting_human"]);

export function isActiveRunStatus(status?: string | null): status is RunStatus {
  return Boolean(status && activeRunStatuses.has(status as RunStatus));
}

export function projectEntryHref(projectId: string, runId?: string | null) {
  return runId ? `/projects/${projectId}/workspace?run=${encodeURIComponent(runId)}` : `/projects/${projectId}/workflow`;
}

export function runStatusLabel(status?: string | null) {
  return ({
    queued: "已排队",
    running: "执行中",
    pausing: "正在保存",
    paused: "已暂停",
    waiting_human: "等你确认",
    completed: "已完成",
    failed: "需处理",
    canceled: "已停止"
  } as Record<string, string>)[status ?? ""] ?? "尚未执行";
}
