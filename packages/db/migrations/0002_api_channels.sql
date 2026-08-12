CREATE TABLE IF NOT EXISTS api_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key text NOT NULL UNIQUE,
  name text NOT NULL,
  platform text NOT NULL,
  capabilities jsonb NOT NULL DEFAULT '[]',
  base_url text NOT NULL,
  auth_type text NOT NULL DEFAULT 'bearer',
  auth_header_name text,
  secret_ciphertext text,
  secret_hint text,
  default_model text,
  config jsonb NOT NULL DEFAULT '{}',
  enabled boolean NOT NULL DEFAULT true,
  is_default boolean NOT NULL DEFAULT false,
  last_test_status text NOT NULL DEFAULT 'untested',
  last_test_mode text,
  last_test_latency_ms integer,
  last_test_message text,
  last_tested_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS api_channels_platform_idx ON api_channels(platform, enabled);
