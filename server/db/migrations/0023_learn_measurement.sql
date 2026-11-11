CREATE TABLE "learn_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"ref" text NOT NULL,
	"day" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "learn_feedback" (
	"user_id" text NOT NULL,
	"slug" text NOT NULL,
	"useful" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "learn_feedback_user_id_slug_pk" PRIMARY KEY("user_id","slug")
);
--> statement-breakpoint
ALTER TABLE "learn_events" ADD CONSTRAINT "learn_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learn_feedback" ADD CONSTRAINT "learn_feedback_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "learn_events_once_idx" ON "learn_events" USING btree ("user_id","kind","ref","day");--> statement-breakpoint
CREATE INDEX "learn_events_kind_day_idx" ON "learn_events" USING btree ("kind","day");--> statement-breakpoint
CREATE INDEX "learn_feedback_slug_idx" ON "learn_feedback" USING btree ("slug");