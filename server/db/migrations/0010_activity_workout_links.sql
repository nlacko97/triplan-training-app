CREATE TABLE "activity_workout_links" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"activity_external_id" text NOT NULL,
	"source" text NOT NULL,
	"planned_external_id" text NOT NULL,
	"intervals_event_id" integer,
	"planned_date" date,
	"sport" text NOT NULL,
	"title" text NOT NULL,
	"workout_text" text NOT NULL,
	"library_workout_id" integer,
	"plan_id" integer,
	"week_number" integer,
	"session_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_reason" text
);
--> statement-breakpoint
ALTER TABLE "activity_workout_links" ADD CONSTRAINT "activity_workout_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_workout_links_activity_unique" ON "activity_workout_links" USING btree ("user_id","activity_external_id");--> statement-breakpoint
CREATE INDEX "activity_workout_links_planned_idx" ON "activity_workout_links" USING btree ("user_id","planned_external_id");