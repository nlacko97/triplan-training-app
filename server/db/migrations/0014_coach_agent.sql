CREATE TABLE "activity_debriefs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"external_id" text NOT NULL,
	"activity_date" date NOT NULL,
	"sport" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"facts" jsonb,
	"summary" text,
	"model" text,
	"error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"feel_rpe" integer,
	"feel_note" text,
	"feel_at" timestamp with time zone,
	"note_id" integer,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD COLUMN "cached_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD COLUMN "reasoning_tokens" integer;--> statement-breakpoint
ALTER TABLE "ai_usage_log" ADD COLUMN "cost_usd" double precision;--> statement-breakpoint
ALTER TABLE "activity_debriefs" ADD CONSTRAINT "activity_debriefs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_debriefs" ADD CONSTRAINT "activity_debriefs_note_id_coach_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."coach_notes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_debriefs_unique" ON "activity_debriefs" USING btree ("user_id","external_id");--> statement-breakpoint
CREATE INDEX "activity_debriefs_status_idx" ON "activity_debriefs" USING btree ("status","created_at");--> statement-breakpoint
-- Backfill list-price cost for rows logged before the column existed (no cache data then).
UPDATE "ai_usage_log" SET "cost_usd" = (coalesce("prompt_tokens", 0) * p.input + coalesce("completion_tokens", 0) * p.output) / 1000000.0
FROM (VALUES ('gpt-4o', 2.5, 10.0), ('gpt-4o-mini', 0.15, 0.6), ('gpt-4.1', 2.0, 8.0), ('gpt-4.1-mini', 0.4, 1.6),
  ('gpt-5', 1.25, 10.0), ('gpt-5-mini', 0.25, 2.0), ('gpt-5-nano', 0.05, 0.4)) AS p(model, input, output)
WHERE "ai_usage_log"."model" = p.model AND "ai_usage_log"."cost_usd" IS NULL;
