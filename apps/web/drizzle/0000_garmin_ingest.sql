CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "garmin_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"sync_type" text NOT NULL,
	"date_from" date,
	"date_to" date,
	"status" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"item_counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"errors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"schema_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garmin_sync_runs_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "garmin_sync_runs_source_check" CHECK ("source" IN ('python-garminconnect', 'garmindb', 'official_garmin')),
	CONSTRAINT "garmin_sync_runs_sync_type_check" CHECK ("sync_type" IN ('today', 'date', 'range', 'backfill')),
	CONSTRAINT "garmin_sync_runs_status_check" CHECK ("status" IN ('pending', 'success', 'partial', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "garmin_raw_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"sync_run_id" uuid NOT NULL,
	"source" text NOT NULL,
	"data_type" text NOT NULL,
	"snapshot_date" date NOT NULL,
	"external_id" text,
	"payload" jsonb NOT NULL,
	"payload_hash" text NOT NULL,
	"raw_size_bytes" integer NOT NULL,
	"raw_file_url" text,
	"fetched_at" timestamp with time zone NOT NULL,
	"schema_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "garmin_raw_snapshots_dedupe_key" UNIQUE NULLS NOT DISTINCT("user_id","source","data_type","snapshot_date","external_id","payload_hash"),
	CONSTRAINT "garmin_raw_snapshots_source_check" CHECK ("source" IN ('python-garminconnect', 'garmindb', 'official_garmin')),
	CONSTRAINT "garmin_raw_snapshots_data_type_check" CHECK ("data_type" IN ('activities', 'daily_summary', 'sleep', 'hrv', 'body_battery', 'stress', 'training_readiness', 'training_status', 'max_metrics', 'activity_details'))
);
--> statement-breakpoint
ALTER TABLE "garmin_sync_runs" ADD CONSTRAINT "garmin_sync_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_raw_snapshots" ADD CONSTRAINT "garmin_raw_snapshots_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "garmin_raw_snapshots" ADD CONSTRAINT "garmin_raw_snapshots_sync_run_id_garmin_sync_runs_id_fk" FOREIGN KEY ("sync_run_id") REFERENCES "public"."garmin_sync_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "garmin_raw_snapshots_user_type_date_idx" ON "garmin_raw_snapshots" USING btree ("user_id","data_type","snapshot_date");