CREATE TABLE "lifestyle_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"entry_date" date NOT NULL,
	"alcohol_units" integer,
	"caffeine_cups" integer,
	"last_caffeine_hour" integer,
	"hydration_l" real,
	"nutrition" integer,
	"stress" integer,
	"illness" integer,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lifestyle_logs" ADD CONSTRAINT "lifestyle_logs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lifestyle_logs_unique" ON "lifestyle_logs" USING btree ("user_id","entry_date");