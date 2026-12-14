"""TDD-first tests for sync_today.

Spec: docs/APP_PLAN.md §12.6, §12.7, §13.1 (P0 endpoints).
Design review (2026-05-09): partial-tolerant manifest, opt-in activity details,
deterministic order.
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path
from typing import Any

import pytest

from athleteos_garmin_sync.config import WorkerConfig
from athleteos_garmin_sync.sync import P0_ENDPOINTS, SyncResult, sync_today


def make_cfg(tmp_path: Path) -> WorkerConfig:
    cfg = WorkerConfig(
        GARMIN_EMAIL="me@example.com",
        GARMIN_PASSWORD="hunter2",  # noqa: S106 - test fixture, not a real password
        GARMINTOKENS=str(tmp_path / "tokens"),
        ATHLETEOS_RAW_DIR=str(tmp_path / "raw"),
    )
    cfg.garmin_tokens.mkdir(parents=True)
    (cfg.garmin_tokens / "oauth1_token.json").write_text("{}", encoding="utf-8")
    return cfg


class _CannedClient:
    """Stand-in for an authenticated Garmin client."""

    def __init__(
        self,
        *,
        activities: list[dict[str, Any]] | dict[str, Any] | None = None,
        raises: dict[str, BaseException] | None = None,
        empty: set[str] | None = None,
    ) -> None:
        self._activities = activities if activities is not None else []
        self._raises = raises or {}
        self._empty = empty or set()
        self.calls: list[tuple[str, tuple[Any, ...]]] = []

    def _maybe_raise(self, name: str) -> None:
        if name in self._raises:
            raise self._raises[name]

    def _record(self, name: str, *args: Any) -> None:
        self.calls.append((name, args))

    def get_full_name(self) -> str:  # used by sync to log a friendly name
        self._record("get_full_name")
        return "Test User"

    def get_user_summary(self, cdate: str) -> dict[str, Any]:
        self._record("get_user_summary", cdate)
        self._maybe_raise("get_user_summary")
        return {} if "get_user_summary" in self._empty else {"steps": 12345, "calories": 2200}

    def get_hrv_data(self, cdate: str) -> dict[str, Any] | None:
        self._record("get_hrv_data", cdate)
        self._maybe_raise("get_hrv_data")
        return None if "get_hrv_data" in self._empty else {"weeklyAvg": 42}

    def get_sleep_data(self, cdate: str) -> dict[str, Any]:
        self._record("get_sleep_data", cdate)
        self._maybe_raise("get_sleep_data")
        return {} if "get_sleep_data" in self._empty else {"sleepTimeSeconds": 26000}

    def get_all_day_stress(self, cdate: str) -> dict[str, Any]:
        self._record("get_all_day_stress", cdate)
        self._maybe_raise("get_all_day_stress")
        return {} if "get_all_day_stress" in self._empty else {"avgStressLevel": 22}

    def get_body_battery(self, startdate: str, enddate: str | None = None) -> list[dict[str, Any]]:
        self._record("get_body_battery", startdate, enddate)
        self._maybe_raise("get_body_battery")
        return [] if "get_body_battery" in self._empty else [{"charged": 50}]

    def get_morning_training_readiness(self, cdate: str) -> dict[str, Any] | None:
        self._record("get_morning_training_readiness", cdate)
        self._maybe_raise("get_morning_training_readiness")
        return None if "get_morning_training_readiness" in self._empty else {"score": 70}

    def get_training_status(self, cdate: str) -> dict[str, Any]:
        self._record("get_training_status", cdate)
        self._maybe_raise("get_training_status")
        return {} if "get_training_status" in self._empty else {"status": "productive"}

    def get_max_metrics(self, cdate: str) -> dict[str, Any]:
        self._record("get_max_metrics", cdate)
        self._maybe_raise("get_max_metrics")
        return {} if "get_max_metrics" in self._empty else {"vo2max": 55}

    def get_activities_fordate(self, fordate: str) -> dict[str, Any] | list[Any]:
        self._record("get_activities_fordate", fordate)
        self._maybe_raise("get_activities_fordate")
        if isinstance(self._activities, list):
            return self._activities
        return self._activities

    def get_activity_details(
        self, activity_id: str, maxchart: int = 2000, maxpoly: int = 4000
    ) -> dict[str, Any]:
        self._record("get_activity_details", activity_id, maxchart, maxpoly)
        self._maybe_raise(f"get_activity_details:{activity_id}")
        return {"activityId": activity_id, "summary": {"distance": 9000}}


def _patch_client(monkeypatch: pytest.MonkeyPatch, client: _CannedClient) -> None:
    monkeypatch.setattr("athleteos_garmin_sync.sync._connect", lambda cfg: client)


def test_p0_endpoints_constant_is_stable() -> None:
    types = [t for t, _, _ in P0_ENDPOINTS]
    assert types == [
        "daily_summary",
        "hrv",
        "sleep",
        "stress",
        "body_battery",
        "training_readiness",
        "training_status",
        "max_metrics",
        "activities",
    ]


def test_sync_today_writes_p0_files(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[{"activityId": 999, "activityName": "morning run"}])
    _patch_client(monkeypatch, client)

    result = sync_today(cfg, today=date(2026, 5, 9), with_details=False)

    day_dir = cfg.raw_dir / "2026" / "05" / "09"
    assert day_dir.is_dir()
    expected_files = {
        "daily-summary.json",
        "hrv.json",
        "sleep.json",
        "stress.json",
        "body-battery.json",
        "training-readiness.json",
        "training-status.json",
        "max-metrics.json",
        "activities.json",
        "manifest.json",
    }
    assert {p.name for p in day_dir.iterdir()} >= expected_files
    assert isinstance(result, SyncResult)
    assert result.snapshot_dir == day_dir
    assert result.error_count == 0


def test_sync_today_does_not_fetch_details_by_default(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[{"activityId": 999}])
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9), with_details=False)
    detail_calls = [c for c in client.calls if c[0] == "get_activity_details"]
    assert detail_calls == []


def test_sync_today_with_details_fetches_each_activity(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[{"activityId": 111}, {"activityId": 222}])
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9), with_details=True, max_details=10)

    detail_calls = [c for c in client.calls if c[0] == "get_activity_details"]
    assert sorted(c[1][0] for c in detail_calls) == ["111", "222"]
    detail_dir = cfg.raw_dir / "2026" / "05" / "09" / "activity-details"
    assert (detail_dir / "111.json").is_file()
    assert (detail_dir / "222.json").is_file()


def test_sync_today_with_details_caps_at_max(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    activities = [{"activityId": i} for i in range(20)]
    client = _CannedClient(activities=activities)
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9), with_details=True, max_details=3)

    detail_calls = [c for c in client.calls if c[0] == "get_activity_details"]
    assert len(detail_calls) == 3


def test_sync_today_records_endpoint_failure_in_manifest(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(
        activities=[],
        raises={"get_training_status": RuntimeError("garmin 500")},
    )
    _patch_client(monkeypatch, client)

    result = sync_today(cfg, today=date(2026, 5, 9))
    assert result.error_count == 1

    manifest_path = cfg.raw_dir / "2026" / "05" / "09" / "manifest.json"
    manifest = json.loads(manifest_path.read_text("utf-8"))
    assert any(err["data_type"] == "training_status" for err in manifest["errors"])
    # Other endpoints still wrote files.
    assert (cfg.raw_dir / "2026" / "05" / "09" / "daily-summary.json").is_file()
    # The failing endpoint did NOT write a file.
    assert not (cfg.raw_dir / "2026" / "05" / "09" / "training-status.json").is_file()


def test_sync_today_skips_details_dir_when_no_activities(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[])
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9), with_details=True, max_details=10)
    detail_dir = cfg.raw_dir / "2026" / "05" / "09" / "activity-details"
    assert not detail_dir.exists()


def test_sync_today_account_hash_is_salted(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[])
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9))
    manifest = json.loads(
        (cfg.raw_dir / "2026" / "05" / "09" / "manifest.json").read_text("utf-8")
    )
    import hashlib

    raw_email_hash = hashlib.sha256(b"me@example.com").hexdigest()
    assert manifest["garmin_account_hash"] != raw_email_hash
    assert len(manifest["garmin_account_hash"]) == 64  # sha256 hex


def test_sync_today_does_not_log_credentials(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    cfg = make_cfg(tmp_path)
    client = _CannedClient(activities=[])
    _patch_client(monkeypatch, client)

    sync_today(cfg, today=date(2026, 5, 9))
    out = capsys.readouterr()
    combined = out.out + out.err
    assert "hunter2" not in combined
    assert "RedBullet" not in combined  # never log a real-world password either
