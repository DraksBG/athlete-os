"""Tests for `upload pending` discovery, payload building, and HTTP transport."""

from __future__ import annotations

import hashlib
import json
from datetime import date
from pathlib import Path
from typing import Any

import httpx
import pytest
import respx

from athleteos_garmin_sync import upload as upload_mod
from athleteos_garmin_sync.upload import (
    PendingDay,
    UploadError,
    build_payload,
    discover_pending,
    idempotency_key_for,
    serialize_body,
    upload_day,
    write_upload_result,
)

INGEST_URL = "https://athleteos.test/api/ingest/v1/garmin-personal"
INGEST_KEY = "test-key-abc"


def _atomic_write(path: Path, data: bytes | str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, str):
        data = data.encode("utf-8")
    path.write_bytes(data)


def _write_day(
    raw_dir: Path,
    sync_date: date,
    *,
    snapshots: dict[str, Any] | None = None,
    extra_files: list[tuple[str, str, dict[str, Any]]] | None = None,
) -> Path:
    """Build a `<raw_dir>/<Y>/<M>/<D>/` with manifest + snapshot files."""
    day_dir = raw_dir / f"{sync_date.year:04d}" / f"{sync_date.month:02d}" / f"{sync_date.day:02d}"

    snapshots = snapshots or {
        "daily_summary": {"foo": 1},
        "hrv": {"hrvReadings": []},
    }
    files_meta = []
    for data_type, payload in snapshots.items():
        body = json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")
        rel = f"{data_type.replace('_', '-')}.json"
        _atomic_write(day_dir / rel, body)
        files_meta.append(
            {"type": data_type, "path": rel, "sha256": hashlib.sha256(body).hexdigest()},
        )

    for data_type, rel_path, payload in extra_files or []:
        body = json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")
        _atomic_write(day_dir / rel_path, body)
        files_meta.append(
            {"type": data_type, "path": rel_path, "sha256": hashlib.sha256(body).hexdigest()},
        )

    manifest = {
        "schema_version": 1,
        "source": "python-garminconnect",
        "sync_date": sync_date.isoformat(),
        "fetched_at": "2026-05-10T12:12:29.515629Z",
        "garmin_account_hash": "deadbeef" * 8,
        "files": files_meta,
        "errors": [],
        "warnings": [],
    }
    _atomic_write(day_dir / "manifest.json", json.dumps(manifest, indent=2, sort_keys=True))
    return day_dir


def test_discover_pending_returns_days_with_manifest(tmp_path: Path) -> None:
    _write_day(tmp_path, date(2026, 5, 9))
    _write_day(tmp_path, date(2026, 5, 10))
    pending = discover_pending(tmp_path)
    assert [p.sync_date for p in pending] == [date(2026, 5, 9), date(2026, 5, 10)]


def test_discover_pending_skips_days_with_accepted_upload_result(tmp_path: Path) -> None:
    day_dir = _write_day(tmp_path, date(2026, 5, 10))
    (day_dir / ".upload_result.json").write_text(
        json.dumps({"status": "accepted"}), encoding="utf-8",
    )
    assert discover_pending(tmp_path) == []


def test_discover_pending_retries_days_with_error_status(tmp_path: Path) -> None:
    day_dir = _write_day(tmp_path, date(2026, 5, 10))
    (day_dir / ".upload_result.json").write_text(
        json.dumps({"status": "error"}), encoding="utf-8",
    )
    pending = discover_pending(tmp_path)
    assert len(pending) == 1


def test_discover_pending_treats_corrupt_result_as_pending(tmp_path: Path) -> None:
    day_dir = _write_day(tmp_path, date(2026, 5, 10))
    (day_dir / ".upload_result.json").write_text("{ not json", encoding="utf-8")
    assert len(discover_pending(tmp_path)) == 1


def test_build_payload_maps_top_level_types(tmp_path: Path) -> None:
    day_dir = _write_day(
        tmp_path,
        date(2026, 5, 10),
        snapshots={"daily_summary": {"foo": 1}, "sleep": {"stages": []}},
    )
    pending = discover_pending(tmp_path)
    assert len(pending) == 1
    payload = build_payload(pending[0])
    assert payload.schema_version == 1
    assert payload.source == "python-garminconnect"
    assert {s.data_type for s in payload.snapshots} == {"daily_summary", "sleep"}
    for snap in payload.snapshots:
        assert snap.external_id is None
        assert len(snap.payload_hash) == 64
        assert snap.raw_size_bytes > 0
    # payload_hash matches sha256 of file bytes
    file_bytes = (day_dir / "daily-summary.json").read_bytes()
    expected = hashlib.sha256(file_bytes).hexdigest()
    daily = next(s for s in payload.snapshots if s.data_type == "daily_summary")
    assert daily.payload_hash == expected


def test_build_payload_splits_activity_details_into_external_id(tmp_path: Path) -> None:
    _write_day(
        tmp_path,
        date(2026, 5, 10),
        snapshots={"daily_summary": {"foo": 1}},
        extra_files=[
            ("activity_details/12345", "activity-details/12345.json", {"id": 12345}),
        ],
    )
    pending = discover_pending(tmp_path)
    payload = build_payload(pending[0])
    detail = next(s for s in payload.snapshots if s.data_type == "activity_details")
    assert detail.external_id == "12345"


def test_idempotency_key_is_deterministic(tmp_path: Path) -> None:
    _write_day(tmp_path, date(2026, 5, 10))
    pending = discover_pending(tmp_path)
    body_a = serialize_body(build_payload(pending[0]))
    body_b = serialize_body(build_payload(pending[0]))
    assert body_a == body_b
    assert idempotency_key_for(date(2026, 5, 10), body_a) == idempotency_key_for(
        date(2026, 5, 10), body_b,
    )
    assert idempotency_key_for(date(2026, 5, 10), body_a).startswith("garmin-personal-2026-05-10-")


def test_idempotency_key_changes_with_body(tmp_path: Path) -> None:
    a = idempotency_key_for(date(2026, 5, 10), b"alpha")
    b = idempotency_key_for(date(2026, 5, 10), b"beta")
    assert a != b


@respx.mock
def test_upload_day_posts_with_correct_headers(tmp_path: Path) -> None:
    _write_day(tmp_path, date(2026, 5, 10))
    pending = discover_pending(tmp_path)
    expected = {
        "status": "accepted",
        "syncRunId": "00000000-0000-0000-0000-000000000001",
        "acceptedSnapshots": 2,
        "duplicateSnapshots": 0,
        "rejectedSnapshots": 0,
        "warnings": [],
    }
    route = respx.post(INGEST_URL).mock(return_value=httpx.Response(200, json=expected))

    outcome = upload_day(
        day=pending[0],
        ingest_url=INGEST_URL,
        ingest_key=INGEST_KEY,
    )

    assert route.called
    request = route.calls.last.request
    assert request.headers["authorization"] == f"Bearer {INGEST_KEY}"
    assert request.headers["x-athleteos-source"] == "python-garminconnect"
    assert request.headers["x-athleteos-idempotency-key"].startswith(
        "garmin-personal-2026-05-10-",
    )
    body = json.loads(request.content)
    assert body["schemaVersion"] == 1
    assert body["source"] == "python-garminconnect"
    assert body["dateFrom"] == "2026-05-10"
    assert outcome.status == "accepted"
    assert outcome.accepted_snapshots == 2


@respx.mock
def test_upload_day_raises_on_non_2xx(tmp_path: Path) -> None:
    _write_day(tmp_path, date(2026, 5, 10))
    pending = discover_pending(tmp_path)
    respx.post(INGEST_URL).mock(
        return_value=httpx.Response(409, json={"error": "key reused"}),
    )
    with pytest.raises(UploadError) as ex:
        upload_day(
            day=pending[0],
            ingest_url=INGEST_URL,
            ingest_key=INGEST_KEY,
        )
    assert "409" in str(ex.value)


def test_write_upload_result_round_trip(tmp_path: Path) -> None:
    outcome = upload_mod.UploadOutcome(
        day_dir=tmp_path,
        sync_date=date(2026, 5, 10),
        status="accepted",
        sync_run_id="abc",
        accepted_snapshots=9,
        duplicate_snapshots=0,
        rejected_snapshots=0,
    )
    write_upload_result(tmp_path, outcome)
    result = json.loads((tmp_path / ".upload_result.json").read_text())
    assert result["status"] == "accepted"
    assert result["syncRunId"] == "abc"
    assert result["acceptedSnapshots"] == 9


def test_pending_day_dataclass_holds_manifest(tmp_path: Path) -> None:
    day_dir = _write_day(tmp_path, date(2026, 5, 10))
    p = PendingDay(
        day_dir=day_dir,
        sync_date=date(2026, 5, 10),
        manifest={"sync_date": "2026-05-10"},
    )
    assert p.day_dir == day_dir
