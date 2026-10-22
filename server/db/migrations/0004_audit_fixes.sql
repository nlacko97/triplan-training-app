-- reconciliation_tasks was previously created by an untracked hand-run
-- 0004_reconciliation_tasks.sql; folded in here idempotently.
CREATE TABLE IF NOT EXISTS "reconciliation_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" integer NOT NULL,
	"session_key" text NOT NULL,
	"type" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX IF EXISTS "recon_match_unique";--> statement-breakpoint
ALTER TABLE "reconciliation_matches" ALTER COLUMN "plan_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "reconciliation_tasks" ALTER COLUMN "plan_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "intervals_icu_config" ADD COLUMN "timezone" text;--> statement-breakpoint
ALTER TABLE "intervals_icu_wellness" ADD COLUMN "raw" jsonb;--> statement-breakpoint
ALTER TABLE "intervals_icu_workouts" ADD COLUMN "raw" jsonb;--> statement-breakpoint
ALTER TABLE "intervals_icu_workouts" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "intervals_icu_workouts" ADD COLUMN "deleted_reason" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "reconciliation_tasks" ADD CONSTRAINT "reconciliation_tasks_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "recon_task_user_unique" ON "reconciliation_tasks" USING btree ("user_id","id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recon_task_open_idx" ON "reconciliation_tasks" USING btree ("user_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "recon_match_plan_unique" ON "reconciliation_matches" USING btree ("user_id","plan_id","session_key");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_jobs_one_running" ON "sync_jobs" USING btree ("user_id","type") WHERE "sync_jobs"."status" = 'running';