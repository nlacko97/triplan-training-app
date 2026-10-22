CREATE TABLE "athlete_threshold_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"effective_date" date NOT NULL,
	"payload" jsonb NOT NULL,
	"source" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "garmin_activities" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"garmin_activity_id" text NOT NULL,
	"activity_date" date NOT NULL,
	"type_key" text,
	"summary" jsonb NOT NULL,
	"computed" jsonb,
	"fit_status" text DEFAULT 'pending' NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "garmin_config" (
	"user_id" text PRIMARY KEY NOT NULL,
	"mode" text DEFAULT 'personal' NOT NULL,
	"api_key_encrypted" text,
	"key_expires_at" timestamp with time zone,
	"connected" boolean DEFAULT false NOT NULL,
	"garmin_user_id" text,
	"timezone" text,
	"last_sync" timestamp with time zone,
	"backfilled_from" date,
	"sync_status" text DEFAULT 'disconnected' NOT NULL,
	"sync_error" text,
	"hr_zones" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "garmin_daily" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"entry_date" date NOT NULL,
	"raw" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"synced_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "garmin_fit_files" (
	"user_id" text NOT NULL,
	"garmin_activity_id" text NOT NULL,
	"fit" "bytea" NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garmin_fit_files_user_id_garmin_activity_id_pk" PRIMARY KEY("user_id","garmin_activity_id")
);
--> statement-breakpoint
ALTER TABLE "athlete_threshold_history" ADD CONSTRAINT "athlete_threshold_history_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_activities" ADD CONSTRAINT "garmin_activities_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_config" ADD CONSTRAINT "garmin_config_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_daily" ADD CONSTRAINT "garmin_daily_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_fit_files" ADD CONSTRAINT "garmin_fit_files_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "athlete_threshold_history_unique" ON "athlete_threshold_history" USING btree ("user_id","effective_date","source");--> statement-breakpoint
CREATE UNIQUE INDEX "garmin_activities_unique" ON "garmin_activities" USING btree ("user_id","garmin_activity_id");--> statement-breakpoint
CREATE INDEX "garmin_activities_user_date" ON "garmin_activities" USING btree ("user_id","activity_date");--> statement-breakpoint
CREATE UNIQUE INDEX "garmin_daily_unique" ON "garmin_daily" USING btree ("user_id","entry_date");