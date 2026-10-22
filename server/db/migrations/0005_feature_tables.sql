CREATE TABLE "activity_durability" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"external_id" text NOT NULL,
	"sport" text NOT NULL,
	"metrics" jsonb NOT NULL,
	"algorithm_version" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_reflow_decisions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" integer NOT NULL,
	"week_number" integer NOT NULL,
	"signature" text NOT NULL,
	"decision" text NOT NULL,
	"thread_id" text,
	"action_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "weekly_reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"plan_id" integer NOT NULL,
	"week_number" integer NOT NULL,
	"week_start_date" date NOT NULL,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"findings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"source" text DEFAULT 'on_demand' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "race_courses" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"race_id" integer NOT NULL,
	"leg" text NOT NULL,
	"profile" jsonb NOT NULL,
	"distance_m" real NOT NULL,
	"gain_m" real NOT NULL,
	"loss_m" real NOT NULL,
	"file_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "threshold_suggestions" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"metric" text NOT NULL,
	"current_value" real,
	"proposed_value" real NOT NULL,
	"confidence" text NOT NULL,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "activity_durability" ADD CONSTRAINT "activity_durability_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_reflow_decisions" ADD CONSTRAINT "plan_reflow_decisions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_reflow_decisions" ADD CONSTRAINT "plan_reflow_decisions_plan_id_training_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."training_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_reviews" ADD CONSTRAINT "weekly_reviews_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_reviews" ADD CONSTRAINT "weekly_reviews_plan_id_training_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."training_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "race_courses" ADD CONSTRAINT "race_courses_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "race_courses" ADD CONSTRAINT "race_courses_race_id_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."races"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "threshold_suggestions" ADD CONSTRAINT "threshold_suggestions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_durability_unique" ON "activity_durability" USING btree ("user_id","external_id");--> statement-breakpoint
CREATE INDEX "activity_durability_user_idx" ON "activity_durability" USING btree ("user_id","sport");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_reflow_decisions_unique" ON "plan_reflow_decisions" USING btree ("user_id","plan_id","week_number","signature");--> statement-breakpoint
CREATE UNIQUE INDEX "weekly_reviews_unique" ON "weekly_reviews" USING btree ("user_id","plan_id","week_number");--> statement-breakpoint
CREATE INDEX "weekly_reviews_user_week_start_idx" ON "weekly_reviews" USING btree ("user_id","week_start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "race_courses_race_leg_unique" ON "race_courses" USING btree ("race_id","leg");--> statement-breakpoint
CREATE INDEX "threshold_suggestions_user_idx" ON "threshold_suggestions" USING btree ("user_id","status","metric");