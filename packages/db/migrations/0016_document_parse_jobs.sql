CREATE TABLE IF NOT EXISTS "document_parse_jobs" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "owner_id" uuid NOT NULL REFERENCES "users"("id"),
  "project_id" uuid REFERENCES "projects"("id") ON DELETE SET NULL,
  "source_name" text NOT NULL,
  "source_mime_type" text NOT NULL,
  "source_size" integer NOT NULL,
  "source_storage_key" text NOT NULL,
  "parsed_storage_key" text,
  "provider" text DEFAULT 'mineru' NOT NULL,
  "provider_task_id" text,
  "provider_data_id" text,
  "model_version" text DEFAULT 'vlm' NOT NULL,
  "status" text DEFAULT 'uploaded' NOT NULL,
  "progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "error" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "document_parse_jobs_owner_idx" ON "document_parse_jobs" ("owner_id", "created_at");
CREATE INDEX IF NOT EXISTS "document_parse_jobs_project_idx" ON "document_parse_jobs" ("project_id", "created_at");
CREATE INDEX IF NOT EXISTS "document_parse_jobs_status_idx" ON "document_parse_jobs" ("status", "updated_at");
