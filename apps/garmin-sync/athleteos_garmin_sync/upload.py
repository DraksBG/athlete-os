"""Worker `upload pending` logic — POSTs day manifests to AthleteOS ingest.

Design (Phase-2 design review 2026-05-10):
- Inline-JSON payload per day (single POST per `manifest.json`).
- `payloadHash` is the sha256 from `manifest.files[].sha256` (raw on-disk file
  bytes). The server stores parsed JSONB plus this hash; if we ever need
  semantic equivalence we use RFC-8785 — not ad-hoc canonical JSON.
- Idempotency-Key = `garmin-personal-{sync_date}-{body_sha256[:8]}`. Re-uploads
  of the same disk state collapse to one server-side run.
- After a successful response, write `.upload_result.json` next to the
  manifest so subsequent `upload pending` runs skip the day.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

import httpx

from .ingest_models import (
    INGEST_SCHEMA_VERSION,
    IngestPayload,
    IngestResponse,
    IngestSnapshot,
)

UPLOAD_RESULT_FILENAME = ".upload_result.json"
MANIFEST_FILENAME = "manifest.json"


class UploadError(RuntimeError):
    """Raised when the ingest endpoint returns a non-2xx response."""


@dataclass(frozen=True)
class PendingDay:
    day_dir: Path
    sync_date: date
    manifest: dict[str, Any]


@dataclass(frozen=True)
class UploadOutcome:
    day_dir: Path
    sync_date: date
    status: str
    sync_run_id: str
    accepted_snapshots: int
    duplicate_snapshots: int
    rejected_snapshots: int


def discover_pending(raw_dir: Path) -> list[PendingDay]:
    """Return days under `raw_dir` that have a manifest but no successful upload result."""
    out: list[PendingDay] = []
    for manifest_path in sorted(raw_dir.glob("*/*/*/manifest.json")):
        day_dir = manifest_path.parent
        result_path = day_dir / UPLOAD_RESULT_FILENAME
        if result_path.exists():
            try:
                prior = json.loads(result_path.read_text(encoding="utf-8"))
                if prior.get("status") in ("accepted", "duplicate"):
                    continue
            except (json.JSONDecodeError, OSError):
                pass
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        sync_date = date.fromisoformat(manifest["sync_date"])
        out.append(PendingDay(day_dir=day_dir, sync_date=sync_date, manifest=manifest))
    return out


def _split_data_type(raw_type: str) -> tuple[str, str | None]:
    """Split `activity_details/123` → (`activity_details`, `123`); plain types → (type, None)."""
    if "/" in raw_type:
        head, _, tail = raw_type.partition("/")
        return head, tail or None
    return raw_type, None


def build_payload(day: PendingDay) -> IngestPayload:
    files: Iterable[dict[str, Any]] = day.manifest.get("files", [])
    snapshots: list[IngestSnapshot] = []
    for entry in files:
        rel_path = entry["path"]
        file_path = day.day_dir / rel_path
        body_bytes = file_path.read_bytes()
        payload_obj = json.loads(body_bytes.decode("utf-8"))
        # Skip null / empty payloads — Garmin returns `null` (training_readiness)
        # or `{}` / `[]` for endpoints with no data yet on the current day.
        # The server's `payload` jsonb column is NOT NULL, so sending null 500s.
        # Empty `{}` / `[]` is technically valid for the column but carries no
        # signal, so we skip it to keep the ingest log clean.
        if payload_obj is None:
            continue
        if isinstance(payload_obj, (dict, list)) and len(payload_obj) == 0:
            continue
        data_type, external_id = _split_data_type(entry["type"])
        snapshots.append(
            IngestSnapshot.model_validate(
                {
                    "dataType": data_type,
                    "snapshotDate": day.sync_date.isoformat(),
                    "externalId": external_id,
                    "payloadHash": entry["sha256"],
                    "rawSizeBytes": len(body_bytes),
                    "payload": payload_obj,
                },
            ),
        )

    fetched_at_raw: str = day.manifest["fetched_at"]
    return IngestPayload.model_validate(
        {
            "schemaVersion": INGEST_SCHEMA_VERSION,
            "source": day.manifest.get("source", "python-garminconnect"),
            "syncType": "today",
            "dateFrom": day.sync_date.isoformat(),
            "dateTo": day.sync_date.isoformat(),
            "fetchedAt": fetched_at_raw,
            "snapshots": [s.model_dump(by_alias=True) for s in snapshots],
        },
    )


def serialize_body(payload: IngestPayload) -> bytes:
    """Stable JSON bytes for the wire and for the idempotency-key hash."""
    return payload.model_dump_json(by_alias=True).encode("utf-8")


def idempotency_key_for(sync_date: date, body_bytes: bytes) -> str:
    digest = hashlib.sha256(body_bytes).hexdigest()
    return f"garmin-personal-{sync_date.isoformat()}-{digest[:8]}"


def write_upload_result(day_dir: Path, outcome: UploadOutcome) -> None:
    target = day_dir / UPLOAD_RESULT_FILENAME
    target.write_text(
        json.dumps(
            {
                "status": outcome.status,
                "syncRunId": outcome.sync_run_id,
                "syncDate": outcome.sync_date.isoformat(),
                "acceptedSnapshots": outcome.accepted_snapshots,
                "duplicateSnapshots": outcome.duplicate_snapshots,
                "rejectedSnapshots": outcome.rejected_snapshots,
                "uploadedAt": datetime.now(UTC).isoformat(timespec="seconds").replace(
                    "+00:00", "Z",
                ),
            },
            indent=2,
            sort_keys=True,
        ),
        encoding="utf-8",
    )


def upload_day(
    *,
    day: PendingDay,
    ingest_url: str,
    ingest_key: str,
    client: httpx.Client | None = None,
    timeout_s: float = 60.0,
) -> UploadOutcome:
    payload = build_payload(day)
    body = serialize_body(payload)
    idem_key = idempotency_key_for(day.sync_date, body)

    headers = {
        "Authorization": f"Bearer {ingest_key}",
        "Content-Type": "application/json",
        "X-AthleteOS-Source": payload.source,
        "X-AthleteOS-Idempotency-Key": idem_key,
    }

    own_client = client is None
    http = client or httpx.Client(timeout=timeout_s)
    try:
        response = http.post(ingest_url, content=body, headers=headers)
    finally:
        if own_client:
            http.close()

    if response.status_code >= 300:
        raise UploadError(
            f"Ingest returned {response.status_code} for {day.sync_date.isoformat()}: "
            f"{response.text[:300]}",
        )

    parsed = IngestResponse.model_validate(response.json())
    return UploadOutcome(
        day_dir=day.day_dir,
        sync_date=day.sync_date,
        status=parsed.status,
        sync_run_id=parsed.sync_run_id,
        accepted_snapshots=parsed.accepted_snapshots,
        duplicate_snapshots=parsed.duplicate_snapshots,
        rejected_snapshots=parsed.rejected_snapshots,
    )
