CREATE TABLE "athlete_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date_of_birth" date,
	"sex" text,
	"height_cm" double precision NOT NULL,
	"current_weight_kg" double precision,
	"target_weight_kg" double precision,
	"estimated_body_fat_pct" double precision,
	"training_goal" text NOT NULL,
	"experience_level" text NOT NULL,
	"preferred_training_days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preferred_strength_days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preferred_run_days" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_weekly_training_days" integer,
	"max_weekly_run_km" double precision,
	"timezone" text,
	"injury_notes" text,
	"health_notes" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "athlete_profiles_training_goal_check" CHECK ("training_goal" IN ('build_endurance', 'build_strength', 'lose_weight', 'maintain', 'compete')),
	CONSTRAINT "athlete_profiles_experience_level_check" CHECK ("experience_level" IN ('beginner', 'intermediate', 'advanced', 'elite')),
	CONSTRAINT "athlete_profiles_sex_check" CHECK ("sex" IS NULL OR "sex" IN ('male', 'female', 'other')),
	CONSTRAINT "athlete_profiles_height_range" CHECK ("height_cm" BETWEEN 100 AND 250),
	CONSTRAINT "athlete_profiles_current_weight_range" CHECK ("current_weight_kg" IS NULL OR ("current_weight_kg" BETWEEN 30 AND 250)),
	CONSTRAINT "athlete_profiles_target_weight_range" CHECK ("target_weight_kg" IS NULL OR ("target_weight_kg" BETWEEN 30 AND 250)),
	CONSTRAINT "athlete_profiles_body_fat_range" CHECK ("estimated_body_fat_pct" IS NULL OR ("estimated_body_fat_pct" BETWEEN 2 AND 60)),
	CONSTRAINT "athlete_profiles_max_training_days_range" CHECK ("max_weekly_training_days" IS NULL OR ("max_weekly_training_days" BETWEEN 0 AND 14)),
	CONSTRAINT "athlete_profiles_max_run_km_range" CHECK ("max_weekly_run_km" IS NULL OR ("max_weekly_run_km" BETWEEN 0 AND 300))
);
--> statement-breakpoint
ALTER TABLE "athlete_profiles" ADD CONSTRAINT "athlete_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "athlete_profiles_user_id_unique" ON "athlete_profiles" USING btree ("user_id");--> statement-breakpoint
-- Per pre-Phase-4 design review: prevent duplicate users via case
-- variations (Owner@x vs owner@x). Postgres `text unique` is
-- case-sensitive by default; this functional unique index closes the gap.
-- The application layer ALSO normalizes email to lower(trim(email)) before
-- every read/write, but the index is defense-in-depth.
CREATE UNIQUE INDEX "users_email_lower_unique" ON "users" (lower("email"));