-- Add `activity_summary` to garmin_raw_snapshots.data_type CHECK constraint.
-- The constraint is built from GARMIN_DATA_TYPES at table-create time; adding
-- a new value to the TS enum doesn't propagate to the existing DB constraint,
-- so prod ingest was 500ing on activity_summary snapshots.

ALTER TABLE "garmin_raw_snapshots" DROP CONSTRAINT "garmin_raw_snapshots_data_type_check";--> statement-breakpoint
ALTER TABLE "garmin_raw_snapshots" ADD CONSTRAINT "garmin_raw_snapshots_data_type_check" CHECK ("data_type" IN ('activities', 'daily_summary', 'sleep', 'hrv', 'body_battery', 'stress', 'training_readiness', 'training_status', 'max_metrics', 'activity_details', 'activity_summary'));
