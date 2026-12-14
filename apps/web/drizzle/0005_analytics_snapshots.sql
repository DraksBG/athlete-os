CREATE TABLE "analytics_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"window_days" integer NOT NULL,
	"metrics" jsonb NOT NULL,
	"data_quality" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "analytics_snapshots_window_days_check" CHECK ("window_days" IN (1, 3, 7, 14, 28, 90))
);
--> statement-breakpoint
ALTER TABLE "analytics_snapshots" ADD CONSTRAINT "analytics_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "analytics_snapshots_user_date_window_unique" ON "analytics_snapshots" USING btree ("user_id","date","window_days");--> statement-breakpoint
CREATE INDEX "analytics_snapshots_user_date_idx" ON "analytics_snapshots" USING btree ("user_id","date");