CREATE TABLE "activity_pairs" (
	"id" serial PRIMARY KEY NOT NULL,
	"workout_a" integer NOT NULL,
	"workout_b" integer NOT NULL,
	"user_a" text NOT NULL,
	"user_b" text NOT NULL,
	"sport" text NOT NULL,
	"status" text NOT NULL,
	"method" text NOT NULL,
	"together_sec" integer NOT NULL,
	"stats" jsonb NOT NULL,
	"algorithm_version" integer NOT NULL,
	"confirmed_by" text,
	"dismissed_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_workout_a_intervals_icu_workouts_id_fk" FOREIGN KEY ("workout_a") REFERENCES "public"."intervals_icu_workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_workout_b_intervals_icu_workouts_id_fk" FOREIGN KEY ("workout_b") REFERENCES "public"."intervals_icu_workouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_user_a_user_id_fk" FOREIGN KEY ("user_a") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_user_b_user_id_fk" FOREIGN KEY ("user_b") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_pairs" ADD CONSTRAINT "activity_pairs_dismissed_by_user_id_fk" FOREIGN KEY ("dismissed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activity_pairs_unique" ON "activity_pairs" USING btree ("workout_a","workout_b");--> statement-breakpoint
CREATE INDEX "activity_pairs_a_idx" ON "activity_pairs" USING btree ("workout_a");--> statement-breakpoint
CREATE INDEX "activity_pairs_b_idx" ON "activity_pairs" USING btree ("workout_b");