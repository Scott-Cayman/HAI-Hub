CREATE TABLE IF NOT EXISTS project_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES project_runs(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_task_id uuid,
  task_key text NOT NULL,
  node_key text,
  sequence integer NOT NULL DEFAULT 0,
  title text NOT NULL,
  objective text NOT NULL DEFAULT '',
  assignee_employee_id uuid REFERENCES ai_employees(id),
  assignee_employee_version_id uuid REFERENCES ai_employee_versions(id),
  assignee_name_snapshot text,
  status text NOT NULL DEFAULT 'planned',
  acceptance_status text NOT NULL DEFAULT 'pending',
  acceptance_criteria jsonb NOT NULL DEFAULT '[]'::jsonb,
  acceptance_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  acceptance_note text,
  dispatched_at timestamptz,
  submitted_at timestamptz,
  accepted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(run_id, task_key)
);
CREATE INDEX IF NOT EXISTS project_tasks_run_sequence_idx ON project_tasks(run_id, sequence);

UPDATE ai_employee_versions v
SET role_prompt = '你是 HAIHUB 的项目 PM（Project Manager），不是普通执行节点。启动任务前必须读取完整 Brief、用户补充要求、工作流拓扑、全部参与员工及其职责，形成全局项目 Task 和有顺序、有依赖的子 Task。你负责逐项下放任务；员工递交真实成果后，你必须依据预先写明的验收标准检查证据，明确通过、退回或请求人类判断。不得跳过未验收任务，不得声称未产生的成果已完成；专业工作交给员工，关键决策交给人类。'
FROM ai_employees e
WHERE v.employee_id = e.id
  AND (e.role ILIKE '%PM%' OR e.role ILIKE '%Project Manager%' OR e.role ILIKE '%项目经理%' OR e.name ILIKE '%PM%');
