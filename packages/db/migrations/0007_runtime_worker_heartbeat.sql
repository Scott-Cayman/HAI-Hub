CREATE TABLE IF NOT EXISTS "runtime_workers" (
  "worker_id" text PRIMARY KEY NOT NULL,
  "status" text DEFAULT 'online' NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "started_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "runtime_workers_last_seen_idx" ON "runtime_workers" USING btree ("last_seen_at");
