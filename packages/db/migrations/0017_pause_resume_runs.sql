ALTER TYPE "public"."run_status" ADD VALUE IF NOT EXISTS 'pausing';
ALTER TYPE "public"."run_status" ADD VALUE IF NOT EXISTS 'paused';

ALTER TABLE "project_runs" ADD COLUMN IF NOT EXISTS "pause_requested_at" timestamp with time zone;
ALTER TABLE "project_runs" ADD COLUMN IF NOT EXISTS "paused_at" timestamp with time zone;
ALTER TABLE "project_runs" ADD COLUMN IF NOT EXISTS "resumed_at" timestamp with time zone;
