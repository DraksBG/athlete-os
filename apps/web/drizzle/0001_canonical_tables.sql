CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"source_activity_id" text,
	"type" text NOT NULL,
	"title" text,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"timezone" text,
	"duration_seconds" integer,
	"moving_duration_seconds" integer,
	"distance_meters" double precision,
	"elevation_gain_meters" double precision,
	"elevation_loss_meters" double precision,
	"avg_hr" integer,
	"max_hr" integer,
	"avg_pace_sec_per_km" double precision,
	"best_pace_sec_per_km" double precision,
	"avg_power" integer,
	"max_power" integer,
	"avg_cadence" double precision,
	"calories" integer,
	"training_load" double precision,
	"aerobic_training_effect" double precision,
	"anaerobic_training_effect" double precision,
	"recovery_time_hours" double precision,
	"perceived_effort" integer,
	"notes" text,
	"raw_snapshot_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_source_check" CHECK ("source" IN ('python-garminconnect', 'garmindb', 'official_garmin'))
);
--> statement-breakpoint
CREATE TABLE "activity_laps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"lap_index" integer NOT NULL,
	"started_at" timestamp with time zone,
	"duration_seconds" integer,
	"distance_meters" double precision,
	"avg_hr" integer,
	"max_hr" integer,
	"avg_pace_sec_per_km" double precision,
	"avg_power" integer,
	"elevation_gain_meters" double precision,
	CONSTRAINT "activity_laps_activity_index_unique" UNIQUE("activity_id","lap_index")
);
--> statement-breakpoint
CREATE TABLE "activity_samples" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"heart_rate" integer,
	"pace_sec_per_km" double precision,
	"power" integer,
	"cadence" integer,
	"altitude_meters" double precision,
	"temperature_c" double precision
);
--> statement-breakpoint
CREATE TABLE "daily_health_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"resting_hr" integer,
	"min_hr" integer,
	"max_hr" integer,
	"avg_hr" integer,
	"hrv_avg" double precision,
	"hrv_7d_avg" double precision,
	"hrv_baseline_low" double precision,
	"hrv_baseline_high" double precision,
	"hrv_status" text,
	"sleep_score" integer,
	"sleep_duration_minutes" integer,
	"deep_sleep_minutes" integer,
	"light_sleep_minutes" integer,
	"rem_sleep_minutes" integer,
	"awake_minutes" integer,
	"stress_avg" double precision,
	"stress_max" double precision,
	"body_battery_morning" integer,
	"body_battery_evening" integer,
	"body_battery_min" integer,
	"body_battery_max" integer,
	"steps" integer,
	"floors" double precision,
	"calories_total" integer,
	"calories_active" integer,
	"intensity_minutes" integer,
	"respiration_avg" double precision,
	"pulse_ox_avg" double precision,
	"vo2max" double precision,
	"garmin_training_readiness" integer,
	"garmin_training_status" text,
	"garmin_recovery_time_hours" double precision,
	"daily_summary_from_snapshot_id" uuid,
	"daily_summary_from_fetched_at" timestamp with time zone,
	"hrv_from_snapshot_id" uuid,
	"hrv_from_fetched_at" timestamp with time zone,
	"sleep_from_snapshot_id" uuid,
	"sleep_from_fetched_at" timestamp with time zone,
	"stress_from_snapshot_id" uuid,
	"stress_from_fetched_at" timestamp with time zone,
	"body_battery_from_snapshot_id" uuid,
	"body_battery_from_fetched_at" timestamp with time zone,
	"training_readiness_from_snapshot_id" uuid,
	"training_readiness_from_fetched_at" timestamp with time zone,
	"training_status_from_snapshot_id" uuid,
	"training_status_from_fetched_at" timestamp with time zone,
	"data_quality" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_normalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_health_summaries_user_date_unique" UNIQUE("user_id","date")
);
--> statement-breakpoint
CREATE TABLE "body_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"weight_kg" double precision,
	"body_fat_pct" double precision,
	"muscle_mass_kg" double precision,
	"water_pct" double precision,
	"source" text NOT NULL,
	"raw_snapshot_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "body_metrics_user_source_measured_at_unique" UNIQUE("user_id","source","measured_at"),
	CONSTRAINT "body_metrics_source_check" CHECK ("source" IN ('python-garminconnect', 'garmindb', 'official_garmin'))
);
--> statement-breakpoint
CREATE TABLE "daily_checkins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"fatigue" integer,
	"soreness" integer,
	"motivation" integer,
	"mood" integer,
	"stress" integer,
	"digestion" integer,
	"sleep_quality_subjective" integer,
	"illness_symptoms" boolean DEFAULT false NOT NULL,
	"pain_score" integer,
	"pain_location" text,
	"travel" boolean DEFAULT false NOT NULL,
	"alcohol" boolean DEFAULT false NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_checkins_user_date_unique" UNIQUE("user_id","date"),
	CONSTRAINT "daily_checkins_fatigue_range" CHECK ("fatigue" IS NULL OR ("fatigue" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_soreness_range" CHECK ("soreness" IS NULL OR ("soreness" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_motivation_range" CHECK ("motivation" IS NULL OR ("motivation" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_mood_range" CHECK ("mood" IS NULL OR ("mood" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_stress_range" CHECK ("stress" IS NULL OR ("stress" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_digestion_range" CHECK ("digestion" IS NULL OR ("digestion" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_sleep_quality_range" CHECK ("sleep_quality_subjective" IS NULL OR ("sleep_quality_subjective" BETWEEN 1 AND 10)),
	CONSTRAINT "daily_checkins_pain_range" CHECK ("pain_score" IS NULL OR ("pain_score" BETWEEN 0 AND 10))
);
--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_raw_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("raw_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_laps" ADD CONSTRAINT "activity_laps_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_samples" ADD CONSTRAINT "activity_samples_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_daily_summary_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("daily_summary_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_hrv_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("hrv_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_sleep_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("sleep_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_stress_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("stress_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_body_battery_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("body_battery_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_training_readiness_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("training_readiness_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_health_summaries" ADD CONSTRAINT "daily_health_summaries_training_status_from_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("training_status_from_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_metrics" ADD CONSTRAINT "body_metrics_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_metrics" ADD CONSTRAINT "body_metrics_raw_snapshot_id_garmin_raw_snapshots_id_fk" FOREIGN KEY ("raw_snapshot_id") REFERENCES "public"."garmin_raw_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "daily_checkins" ADD CONSTRAINT "daily_checkins_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "activities_source_activity_id_unique" ON "activities" USING btree ("user_id","source","source_activity_id") WHERE "source_activity_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "activities_user_started_at_idx" ON "activities" USING btree ("user_id","started_at");--> statement-breakpoint
CREATE INDEX "activities_user_type_started_at_idx" ON "activities" USING btree ("user_id","type","started_at");--> statement-breakpoint
CREATE INDEX "activity_laps_activity_id_idx" ON "activity_laps" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "activity_samples_activity_recorded_at_idx" ON "activity_samples" USING btree ("activity_id","recorded_at");--> statement-breakpoint
CREATE INDEX "daily_health_summaries_user_date_idx" ON "daily_health_summaries" USING btree ("user_id","date");--> statement-breakpoint
CREATE INDEX "body_metrics_user_measured_at_idx" ON "body_metrics" USING btree ("user_id","measured_at");