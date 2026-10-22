CREATE TABLE "workout_library" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"sport" text NOT NULL,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workout_pushes" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"external_id" text NOT NULL,
	"intervals_event_id" integer,
	"event_date" date NOT NULL,
	"content_hash" text NOT NULL,
	"parse_diffs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"intervals_load" integer,
	"intervals_moving_time" integer,
	"pushed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workout_library" ADD CONSTRAINT "workout_library_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workout_pushes" ADD CONSTRAINT "workout_pushes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workout_library_user_idx" ON "workout_library" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workout_pushes_user_external_unique" ON "workout_pushes" USING btree ("user_id","external_id");