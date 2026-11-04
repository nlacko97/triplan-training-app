CREATE TABLE "feature_comments" (
	"id" serial PRIMARY KEY NOT NULL,
	"idea_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"kind" text DEFAULT 'comment' NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_ideas" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"pitch" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"category" text DEFAULT 'coaching' NOT NULL,
	"status" text DEFAULT 'idea' NOT NULL,
	"effort" text,
	"visibility" text DEFAULT 'admin' NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"author_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_ideas_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "feature_votes" (
	"idea_id" integer NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_votes_idea_id_user_id_pk" PRIMARY KEY("idea_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "feature_comments" ADD CONSTRAINT "feature_comments_idea_id_feature_ideas_id_fk" FOREIGN KEY ("idea_id") REFERENCES "public"."feature_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_comments" ADD CONSTRAINT "feature_comments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_ideas" ADD CONSTRAINT "feature_ideas_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_votes" ADD CONSTRAINT "feature_votes_idea_id_feature_ideas_id_fk" FOREIGN KEY ("idea_id") REFERENCES "public"."feature_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_votes" ADD CONSTRAINT "feature_votes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feature_comments_idea_idx" ON "feature_comments" USING btree ("idea_id","created_at");--> statement-breakpoint
CREATE INDEX "feature_ideas_status_idx" ON "feature_ideas" USING btree ("status","visibility");