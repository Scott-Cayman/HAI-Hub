export type PmAcceptanceDraft = {
  accepted: boolean;
  summary: string;
  evidence: string[];
  issues: string[];
  nextTaskInstruction: string;
};

export type AcceptanceSubmission = {
  artifactId: string;
  title: string;
  artifactType: string;
  storageKey?: string | null;
  mimeType?: string | null;
  output: Record<string, unknown>;
};

export function finalizePmAcceptance(draft: PmAcceptanceDraft, submission: AcceptanceSubmission): PmAcceptanceDraft {
  const blockers = hardBlockers(submission);
  if (blockers.length) {
    return {
      ...draft,
      accepted: false,
      summary: `退回：交付物存在 ${blockers.length} 项阻断问题。`,
      issues: unique([...blockers, ...draft.issues]),
      nextTaskInstruction: blockers.join("；")
    };
  }
  if (draft.accepted) return { ...draft, issues: unique(draft.issues), evidence: unique(draft.evidence) };
  const issues = unique(draft.issues);
  return {
    ...draft,
    accepted: true,
    summary: issues.length
      ? `有条件通过。核心交付物有效，PM 提出的 ${issues.length} 项质量改进意见已记录为非阻断事项，流程继续推进。`
      : "有条件通过。核心交付物有效，流程继续推进。",
    evidence: unique([...draft.evidence, "核心交付物已真实生成并可供下游继续使用。"]),
    issues,
    nextTaskInstruction: [draft.nextTaskInstruction, issues.length ? `后续节点在不阻断主流程的前提下吸收这些改进项：${issues.join("；")}` : ""].filter(Boolean).join("\n")
  };
}

function hardBlockers(submission: AcceptanceSubmission) {
  const blockers: string[] = [];
  if (!submission.artifactId || !submission.title.trim() || !submission.artifactType.trim()) blockers.push("交付物标识、标题或类型缺失");
  const serialized = safeSerialize(submission.output);
  if (!serialized || serialized === "{}" || serialized.length < 20) blockers.push("交付内容为空或无法供下游使用");
  if (submission.output.isMock === true || submission.output.mode === "mock") blockers.push("生产运行返回了 Mock 产物");
  if (submission.artifactType === "image" && (!submission.storageKey || !submission.mimeType)) blockers.push("图片产物没有真实文件或媒体类型");
  return blockers;
}

function safeSerialize(value: unknown) {
  try { return JSON.stringify(value); } catch { return ""; }
}

function unique(values: string[]) { return [...new Set(values.map((value) => value.trim()).filter(Boolean))]; }
