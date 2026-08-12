CREATE TABLE IF NOT EXISTS work_stage_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  node_type text NOT NULL DEFAULT 'agent_task',
  default_employee_id uuid REFERENCES ai_employees(id) ON DELETE SET NULL,
  required_capabilities jsonb NOT NULL DEFAULT '[]',
  default_instruction text NOT NULL DEFAULT '',
  requires_human_confirmation boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS work_stage_templates_order_idx ON work_stage_templates(enabled, sort_order);

INSERT INTO work_stage_templates(id,key,name,description,node_type,default_employee_id,required_capabilities,default_instruction,requires_human_confirmation,sort_order) VALUES
('50000000-0000-4000-8000-000000000001','research','调研分析','补充市场、用户或竞品研究','agent_task','20000000-0000-4000-8000-000000000002','["web_search","structured_output"]','检索并核验与项目有关的信息，形成带来源的结构化调研结论。',false,10),
('50000000-0000-4000-8000-000000000002','visual','视觉需求整理','梳理视觉目标、风格、内容与制作约束','agent_task','20000000-0000-4000-8000-000000000004','["file_read","structured_output"]','结合项目 Brief 与上游成果整理可直接交给设计执行的视觉需求。',false,20),
('50000000-0000-4000-8000-000000000003','image','图片生成','根据上游视觉需求生成图片成果','agent_task','20000000-0000-4000-8000-000000000005','["image_generation","file_read"]','读取视觉需求并生成符合项目目标的图片成果，同时记录生成说明。',false,30),
('50000000-0000-4000-8000-000000000004','manager','Manager 汇报','汇总前序成果并形成阶段判断','manager','20000000-0000-4000-8000-000000000001','["file_read","structured_output"]','汇总前序工作成果、识别风险并提出明确的下一步建议。',false,40),
('50000000-0000-4000-8000-000000000005','human','人工确认','暂停工作流，等待项目负责人的审核与决策','human_confirmation',NULL,'[]','审核上游成果并给出通过、修改、重新生成或终止的明确决策。',true,50)
ON CONFLICT (key) DO NOTHING;
