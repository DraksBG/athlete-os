"""Tests for the Pydantic ingest contract.

Mirrors the Zod tests in `packages/schemas/src/ingest/ingest.test.ts`. The two
sides MUST agree shape-by-shape — the round-trip test in Phase-2 Session 5
verifies that worker output deserializes server-side.
"""

from __future__ import annotations

import json

import pytest
from pydantic import ValidationError

from athleteos_garmin_sync.ingest_models import (
    GARMIN_DATA_TYPES,
    GARMIN_SYNC_SOURCES,
    GARMIN_SYNC_STATUSES,
    GARMIN_SYNC_TYPES,
    INGEST_SCHEMA_VERSION,
    IngestPayload,
    IngestResponse,
    IngestSnapshot,
)

VALID_SHA = "a" * 64
VALID_SNAPSHOT = {
    "dataType": "daily_summary",
    "snapshotDate": "2026-05-10",
    "externalId": None,
    "payloadHash": VALID_SHA,
    "rawSizeBytes": 1234,
    "payload": {"foo": "bar"},
}
VALID_PAYLOAD = {
    "schemaVersion": 1,
    "source": "python-garminconnect",
    "syncType": "today",
    "dateFrom": "2026-05-10",
    "dateTo": "2026-05-10",
    "fetchedAt": "2026-05-10T12:12:29.515629Z",
    "snapshots": [VALID_SNAPSHOT],
}


def test_schema_version_is_one() -> None:
    assert INGEST_SCHEMA_VERSION == 1


def test_data_type_list_includes_activity_details_and_summary() -> None:
    assert GARMIN_DATA_TYPES == (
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


def test_enum_constants_match_canonical_values() -> None:
    assert "python-garminconnect" in GARMIN_SYNC_SOURCES
    assert GARMIN_SYNC_TYPES == ("today", "date", "range", "backfill")
    assert GARMIN_SYNC_STATUSES == ("pending", "success", "partial", "failed")


def test_snapshot_accepts_valid_payload() -> None:
    snap = IngestSnapshot.model_validate(VALID_SNAPSHOT)
    assert snap.data_type == "daily_summary"
    assert snap.external_id is None
    assert snap.raw_size_bytes == 1234


def test_snapshot_accepts_string_external_id_for_activity_details() -> None:
    snap = IngestSnapshot.model_validate(
        {**VALID_SNAPSHOT, "dataType": "activity_details", "externalId": "12345"},
    )
    assert snap.data_type == "activity_details"
    assert snap.external_id == "12345"


def test_snapshot_rejects_unknown_data_type() -> None:
    with pytest.raises(ValidationError):
        IngestSnapshot.model_validate({**VALID_SNAPSHOT, "dataType": "weight"})


def test_snapshot_rejects_empty_external_id() -> None:
    with pytest.raises(ValidationError):
        IngestSnapshot.model_validate({**VALID_SNAPSHOT, "externalId": ""})


def test_snapshot_rejects_uppercase_payload_hash() -> None:
    with pytest.raises(ValidationError):
        IngestSnapshot.model_validate({**VALID_SNAPSHOT, "payloadHash": "A" * 64})


def test_snapshot_rejects_negative_raw_size_bytes() -> None:
    with pytest.raises(ValidationError):
        IngestSnapshot.model_validate({**VALID_SNAPSHOT, "rawSizeBytes": -1})


def test_snapshot_rejects_extra_keys() -> None:
    with pytest.raises(ValidationError):
        IngestSnapshot.model_validate({**VALID_SNAPSHOT, "unknown": "nope"})


def test_payload_accepts_valid_input() -> None:
    payload = IngestPayload.model_validate(VALID_PAYLOAD)
    assert payload.schema_version == 1
    assert payload.source == "python-garminconnect"
    assert len(payload.snapshots) == 1


def test_payload_serializes_to_camel_case_json() -> None:
    payload = IngestPayload.model_validate(VALID_PAYLOAD)
    wire = json.loads(payload.model_dump_json(by_alias=True))
    assert wire["schemaVersion"] == 1
    assert wire["syncType"] == "today"
    assert wire["dateFrom"] == "2026-05-10"
    assert wire["fetchedAt"].endswith("Z")
    snap = wire["snapshots"][0]
    assert snap["dataType"] == "daily_summary"
    assert snap["payloadHash"] == VALID_SHA
    assert snap["rawSizeBytes"] == 1234


def test_payload_rejects_schema_version_mismatch() -> None:
    with pytest.raises(ValidationError):
        IngestPayload.model_validate({**VALID_PAYLOAD, "schemaVersion": 2})


def test_payload_rejects_empty_snapshots() -> None:
    with pytest.raises(ValidationError):
        IngestPayload.model_validate({**VALID_PAYLOAD, "snapshots": []})


def test_payload_rejects_non_utc_fetched_at() -> None:
    with pytest.raises(ValidationError):
        IngestPayload.model_validate(
            {**VALID_PAYLOAD, "fetchedAt": "2026-05-10T12:12:29+00:00"},
        )


def test_payload_rejects_reversed_date_range() -> None:
    with pytest.raises(ValidationError):
        IngestPayload.model_validate(
            {**VALID_PAYLOAD, "dateFrom": "2026-05-11", "dateTo": "2026-05-10"},
        )


def test_response_accepts_well_formed_input() -> None:
    resp = IngestResponse.model_validate(
        {
            "status": "accepted",
            "syncRunId": "123e4567-e89b-12d3-a456-426614174000",
            "acceptedSnapshots": 9,
            "duplicateSnapshots": 0,
            "rejectedSnapshots": 0,
            "warnings": [],
        },
    )
    assert resp.status == "accepted"
    assert resp.accepted_snapshots == 9


def test_response_rejects_negative_counts() -> None:
    with pytest.raises(ValidationError):
        IngestResponse.model_validate(
            {
                "status": "accepted",
                "syncRunId": "abc",
                "acceptedSnapshots": -1,
                "duplicateSnapshots": 0,
                "rejectedSnapshots": 0,
                "warnings": [],
            },
        )
