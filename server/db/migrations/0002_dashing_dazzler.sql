ALTER TABLE "coach_actions" ADD COLUMN "status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "coach_actions" ADD COLUMN "risk_level" text;--> statement-breakpoint
ALTER TABLE "coach_actions" ADD COLUMN "policy_evaluation" jsonb;--> statement-breakpoint
ALTER TABLE "coach_actions" ADD COLUMN "applied_change" jsonb;--> statement-breakpoint
CREATE INDEX "coach_actions_thread_created_idx" ON "coach_actions" USING btree ("thread_id","created_at");