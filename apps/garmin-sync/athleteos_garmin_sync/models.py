"""Pydantic models for the ingest payload.

Spec: docs/APP_PLAN.md §28.2. Only the surface needed for Phase 0/1 lives here;
fuller models land alongside their phase.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict


class GarminSnapshot(BaseModel):
    model_config = ConfigDict(extra="forbid")

    data_type: str
    snapshot_date: date
    external_id: str | None = None
    payload_hash: str
    payload: dict[str, Any]


class GarminIngestPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source: Literal["python-garminconnect"]
    sync_type: Literal["today", "date", "range", "backfill"]
    date_from: date
    date_to: date
    fetched_at: datetime
    snapshots: list[GarminSnapshot]
