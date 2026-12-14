"""Tests for the fixture sanitizer.

Phase-2 design review 2026-05-10: never commit raw Garmin payloads with PII.
The sanitizer redacts user IDs, name fragments in URL strings, and the
salted account hash in the manifest, then recomputes every file's sha256.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from athleteos_garmin_sync.sanitize import (
    REDACTED_ACCOUNT_HASH,
    REDACTED_NAME_FRAGMENTS,
    REDACTED_USER_ID,
    sanitize_day,
)


def _atomic_write(path: Path, content: bytes | str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(content, str):
        content = content.encode("utf-8")
    path.write_bytes(content)


def _build_source_day(source_dir: Path, sync_date: date) -> None:
    daily = {
        "userProfileId": 31835776,
        "calendarDate": sync_date.isoformat(),
        "averageStressLevel": 46,
    }
    activities = {
        "ActivitiesForDay": {
            "payload": [],
            "requestUrl": "/activitylist-service/activities/fordailysummary/A.Athlete",
        },
        "userId": 31835776,
    }
    daily_bytes = json.dumps(daily, indent=2, sort_keys=True).encode("utf-8")
    act_bytes = json.dumps(activities, indent=2, sort_keys=True).encode("utf-8")

    _atomic_write(source_dir / "daily-summary.json", daily_bytes)
    _atomic_write(source_dir / "activities.json", act_bytes)

    manifest = {
        "schema_version": 1,
        "source": "python-garminconnect",
        "sync_date": sync_date.isoformat(),
        "fetched_at": "2026-05-10T12:12:29.515629Z",
        "garmin_account_hash": "9e635912654ef53d42a985853a3026e6e929ad72bc64effda45f513276057604",
        "files": [
            {
                "type": "daily_summary",
                "path": "daily-summary.json",
                "sha256": hashlib.sha256(daily_bytes).hexdigest(),
            },
            {
                "type": "activities",
                "path": "activities.json",
                "sha256": hashlib.sha256(act_bytes).hexdigest(),
            },
        ],
        "errors": [],
        "warnings": [],
    }
    _atomic_write(source_dir / "manifest.json", json.dumps(manifest, indent=2, sort_keys=True))


@pytest.fixture
def sanitized(tmp_path: Path) -> Path:
    source_dir = tmp_path / "source"
    target_dir = tmp_path / "target"
    _build_source_day(source_dir, date(2026, 5, 10))
    sanitize_day(source_dir=source_dir, target_dir=target_dir)
    return target_dir


def test_sanitize_redacts_user_id_keys(sanitized: Path) -> None:
    daily = json.loads((sanitized / "daily-summary.json").read_text())
    activities = json.loads((sanitized / "activities.json").read_text())
    assert daily["userProfileId"] == REDACTED_USER_ID
    assert activities["userId"] == REDACTED_USER_ID


def test_sanitize_redacts_name_in_urls(sanitized: Path) -> None:
    activities = json.loads((sanitized / "activities.json").read_text())
    url = activities["ActivitiesForDay"]["requestUrl"]
    for needle, replacement in REDACTED_NAME_FRAGMENTS.items():
        assert needle not in url
        assert replacement in url


def test_sanitize_replaces_account_hash(sanitized: Path) -> None:
    manifest = json.loads((sanitized / "manifest.json").read_text())
    assert manifest["garmin_account_hash"] == REDACTED_ACCOUNT_HASH


def test_sanitize_recomputes_sha256_to_match_new_bytes(sanitized: Path) -> None:
    manifest = json.loads((sanitized / "manifest.json").read_text())
    for entry in manifest["files"]:
        actual = hashlib.sha256((sanitized / entry["path"]).read_bytes()).hexdigest()
        assert entry["sha256"] == actual


def test_sanitize_writes_canonical_body_json(sanitized: Path) -> None:
    body: dict[str, Any] = json.loads((sanitized / "body.json").read_text())
    assert body["schemaVersion"] == 1
    assert body["source"] == "python-garminconnect"
    assert body["dateFrom"] == "2026-05-10"
    assert body["dateTo"] == "2026-05-10"
    types = sorted(s["dataType"] for s in body["snapshots"])
    assert types == ["activities", "daily_summary"]
    for snap in body["snapshots"]:
        assert len(snap["payloadHash"]) == 64
        assert snap["rawSizeBytes"] > 0
