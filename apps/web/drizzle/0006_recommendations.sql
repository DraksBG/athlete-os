CREATE TABLE "recommendations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"date" date NOT NULL,
	"target_date" date NOT NULL,
	"readiness_score" integer NOT NULL,
	"readiness_zone" text NOT NULL,
	"recommendation_type" text NOT NULL,
	"session_title" text NOT NULL,
	"session_details" jsonb NOT NULL,
	"risk_level" text NOT NULL,
	"confidence" text NOT NULL,
	"deterministic_reasons" jsonb NOT NULL,
	"positive_signals" jsonb NOT NULL,
	"caution_signals" jsonb NOT NULL,
	"data_quality_warnings" jsonb NOT NULL,
	"ai_explanation" text,
	"ai_provider" text,
	"ai_model" text,
	"ai_output" jsonb,
	"accepted" boolean,
	"user_feedback" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recommendations_zone_check" CHECK ("readiness_zone" IN ('prime', 'good', 'caution', 'recovery', 'red_flag')),
	CONSTRAINT "recommendations_risk_check" CHECK ("risk_level" IN ('low', 'medium', 'high')),
	CONSTRAINT "recommendations_confidence_check" CHECK ("confidence" IN ('low', 'medium', 'high')),
	CONSTRAINT "recommendations_score_range" CHECK ("readiness_score" BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recommendations_user_target_date_unique" ON "recommendations" USING btree ("user_id","target_date");
