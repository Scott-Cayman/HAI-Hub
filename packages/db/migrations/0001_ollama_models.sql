INSERT INTO model_policies(id,key,name,provider,model_id,config) VALUES
('30000000-0000-4000-8000-000000000006','ollama_gemma4_e4b','Ollama 本地 · Gemma 4 8B','ollama','gemma4:e4b','{"parameterSize":"8.0B","quantization":"Q4_K_M","thinking":false,"numPredict":2048}'::jsonb),
('30000000-0000-4000-8000-000000000007','ollama_gemma4_26b','Ollama 本地 · Gemma 4 26B','ollama','gemma4:26b','{"parameterSize":"25.8B","quantization":"Q4_K_M","thinking":false,"numPredict":2048}'::jsonb),
('30000000-0000-4000-8000-000000000008','ollama_gemma4_31b','Ollama 本地 · Gemma 4 31B','ollama','gemma4:31b','{"parameterSize":"31.3B","quantization":"Q4_K_M","thinking":false,"numPredict":2048}'::jsonb)
ON CONFLICT (key) DO UPDATE SET name=EXCLUDED.name, provider=EXCLUDED.provider, model_id=EXCLUDED.model_id, config=EXCLUDED.config, enabled=true, updated_at=now();

UPDATE ai_employee_versions
SET model_policy_id='30000000-0000-4000-8000-000000000006'
WHERE employee_id IN (
  '20000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000002',
  '20000000-0000-4000-8000-000000000003',
  '20000000-0000-4000-8000-000000000004',
  '20000000-0000-4000-8000-000000000005',
  '20000000-0000-4000-8000-000000000006'
);
