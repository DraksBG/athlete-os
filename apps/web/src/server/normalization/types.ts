import type { GarminDataType } from "@athleteos/schemas/ingest";

import type { NewActivity } from "../db/schema";
import type { DailyHealthGroupValues } from "./daily-health-upsert";
import type { DailyHealthGroup } from "./groups";

export interface SnapshotInput {
  id: string;
  userId: string;
  source: string;
  dataType: GarminDataType;
  snapshotDate: string; // YYYY-MM-DD
  externalId: string | null;
  payload: unknown;
  fetchedAt: Date;
}

export type NormalizationOutput =
  | {
      kind: "daily_health";
      group: DailyHealthGroup;
      date: string;
      values: DailyHealthGroupValues;
    }
  | {
      kind: "activity";
      row: NewActivity;
    }
  | {
      kind: "noop";
      reason: string;
    };

export type Normalizer = (snapshot: SnapshotInput) => NormalizationOutput[];

export interface NormalizationOutcome {
  snapshotId: string;
  dataType: GarminDataType;
  status: "ok" | "skipped" | "error";
  outputs: number; // count of canonical writes attempted
  applied: number; // count of writes that actually changed state
  reason?: string;
  error?: string;
}
