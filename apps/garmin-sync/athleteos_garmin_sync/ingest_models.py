"""Pydantic mirror of `packages/schemas/src/ingest/index.ts`.

Wire format is camelCase JSON; Python fields stay snake_case via aliases.
Use `model_dump_json(by_alias=True)` when serializing to the wire.

Spec: docs/APP_PLAN.md §16.1, Phase-2 design review 2026-05-10.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from pydantic.alias_generators import to_camel

INGEST_SCHEMA_VERSION = 1

GARMIN_SYNC_SOURCES: tuple[str, ...] = (
    "python-garminconnect",
    "garmindb",
    "official_garmin",
)
GARMIN_SYNC_TYPES: tuple[str, ...] = ("today", "date", "range", "backfill")
GARMIN_SYNC_STATUSES: tuple[str, ...] = ("pending", "success", "partial", "failed")
GARMIN_DATA_TYPES: tuple[str, ...] = (
    "activities",
    "daily_summary",
    "sleep",
    "hrv",
    "body_battery",
    "stress",
    "training_readiness",
    "training_status",
    "max_metrics",
    "activity_details",
    "activity_summary",
)

GarminSyncSource = Literal[
    "python-garminconnect", "garmindb", "official_garmin"
]
GarminSyncType = Literal["today", "date", "range", "backfill"]
GarminSyncStatus = Literal["pending", "success", "partial", "failed"]
GarminDataType = Literal[
    "activities",
    "daily_summary",
    "sleep",
    "hrv",
    "body_battery",
    "stress",
    "training_readiness",
    "training_status",
    "max_metrics",
    "activity_details",
    "activity_summary",
]

NonEmptyStr = Annotated[str, StringConstraints(min_length=1)]
Sha256Hex = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]

_UTC_ISO_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$")


class _AliasedModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        populate_by_name=True,
        alias_generator=to_camel,
    )


class IngestSnapshot(_AliasedModel):
    data_type: GarminDataType
    snapshot_date: date
    external_id: NonEmptyStr | None = None
    payload_hash: Sha256Hex
    raw_size_bytes: int = Field(ge=0)
    payload: Any


class IngestPayload(_AliasedModel):
    schema_version: Literal[1]
    source: GarminSyncSource
    sync_type: GarminSyncType
    date_from: date
    date_to: date
    fetched_at: datetime
    snapshots: list[IngestSnapshot] = Field(min_length=1)

    @model_validator(mode="after")
    def _date_order(self) -> IngestPayload:
        if self.date_from > self.date_to:
            raise ValueError("dateFrom must be ≤ dateTo")
        return self

    @model_validator(mode="before")
    @classmethod
    def _utc_iso_z(cls, data: Any) -> Any:
        if isinstance(data, dict):
            ts = data.get("fetchedAt") or data.get("fetched_at")
            if isinstance(ts, str) and not _UTC_ISO_RE.match(ts):
                raise ValueError("fetchedAt must be UTC ISO-8601 ending in Z")
        return data


class IngestResponse(_AliasedModel):
    status: Literal["accepted", "duplicate"]
    sync_run_id: str
    accepted_snapshots: int = Field(ge=0)
    duplicate_snapshots: int = Field(ge=0)
    rejected_snapshots: int = Field(ge=0)
    warnings: list[str]


__all__ = [
    "GARMIN_DATA_TYPES",
    "GARMIN_SYNC_SOURCES",
    "GARMIN_SYNC_STATUSES",
    "GARMIN_SYNC_TYPES",
    "INGEST_SCHEMA_VERSION",
    "GarminDataType",
    "GarminSyncSource",
    "GarminSyncStatus",
    "GarminSyncType",
    "IngestPayload",
    "IngestResponse",
    "IngestSnapshot",
]
