"""TDD-first tests for the Garmin snapshot writer.

Spec: docs/APP_PLAN.md §12.6 (raw layout) and §12.7 (manifest format).
tests pin the contract before implementation.
"""

from __future__ import annotations

import hashlib
import json
from datetime import date

import pytest

from athleteos_garmin_sync.snapshots import SnapshotWriter, build_manifest


@pytest.fixture
def writer(tmp_path):
    return SnapshotWriter(raw_dir=tmp_path, sync_date=date(2026, 5, 9))


def test_directory_layout_matches_yyyy_mm_dd(writer, tmp_path):
    writer.write("daily_summary", {"steps": 12345})
    expected = tmp_path / "2026" / "05" / "09" / "daily-summary.json"
    assert expected.is_file()


def test_filename_kebab_case(writer, tmp_path):
    writer.write("training_status", {"status": "productive"})
    assert (tmp_path / "2026" / "05" / "09" / "training-status.json").is_file()


def test_payload_serialized_stable_json(writer, tmp_path):
    writer.write("daily_summary", {"b": 1, "a": 2})
    raw = (tmp_path / "2026" / "05" / "09" / "daily-summary.json").read_text("utf-8")
    parsed = json.loads(raw)
    assert parsed == {"b": 1, "a": 2}
    # sort_keys ensures deterministic byte output
    assert raw.index('"a"') < raw.index('"b"')


def test_hash_is_deterministic(writer):
    rec1 = writer.write("daily_summary", {"steps": 12345})
    rec2 = writer.write("daily_summary", {"steps": 12345})
    assert rec1.sha256 == rec2.sha256


def test_hash_changes_with_payload(writer):
    rec1 = writer.write("daily_summary", {"steps": 1})
    rec2 = writer.write("daily_summary", {"steps": 2})
    assert rec1.sha256 != rec2.sha256


def test_hash_matches_file_contents(writer, tmp_path):
    rec = writer.write("daily_summary", {"steps": 12345})
    actual = hashlib.sha256(
        (tmp_path / "2026" / "05" / "09" / "daily-summary.json").read_bytes()
    ).hexdigest()
    assert rec.sha256 == actual


def test_none_payload_is_persisted_as_null(writer, tmp_path):
    rec = writer.write("hrv", None)
    raw = (tmp_path / "2026" / "05" / "09" / "hrv.json").read_text("utf-8")
    assert json.loads(raw) is None
    assert rec.sha256


def test_empty_dict_payload_persisted(writer, tmp_path):
    writer.write("body_composition", {})
    raw = (tmp_path / "2026" / "05" / "09" / "body-composition.json").read_text("utf-8")
    assert json.loads(raw) == {}


def test_empty_list_payload_persisted(writer, tmp_path):
    writer.write("activities", [])
    raw = (tmp_path / "2026" / "05" / "09" / "activities.json").read_text("utf-8")
    assert json.loads(raw) == []


def test_activity_detail_under_subdir(writer, tmp_path):
    writer.write_activity_detail("123456789", {"id": 123456789})
    expected = tmp_path / "2026" / "05" / "09" / "activity-details" / "123456789.json"
    assert expected.is_file()


def test_atomic_write_no_tmp_left_behind(writer, tmp_path):
    writer.write("daily_summary", {"steps": 12345})
    day_dir = tmp_path / "2026" / "05" / "09"
    leftover = list(day_dir.glob("*.tmp"))
    assert leftover == []


def test_rewriting_same_payload_is_idempotent(writer, tmp_path):
    rec1 = writer.write("daily_summary", {"steps": 12345})
    rec2 = writer.write("daily_summary", {"steps": 12345})
    assert rec1.path == rec2.path
    assert rec1.sha256 == rec2.sha256


def test_manifest_lists_every_file(writer, tmp_path):
    a = writer.write("daily_summary", {"steps": 1})
    b = writer.write("hrv", None)
    c = writer.write_activity_detail("999", {"id": 999})
    manifest = build_manifest(
        sync_date=date(2026, 5, 9),
        files=[a, b, c],
        errors=[],
        warnings=[],
        garmin_account_hash="sha256-redacted-hash",
    )
    assert manifest["schema_version"] == 1
    assert manifest["source"] == "python-garminconnect"
    assert manifest["sync_date"] == "2026-05-09"
    assert manifest["garmin_account_hash"] == "sha256-redacted-hash"
    expected_types = {"daily_summary", "hrv", "activity_details/999"}
    assert {f["type"] for f in manifest["files"]} == expected_types
    for entry in manifest["files"]:
        assert entry["sha256"]
        assert entry["path"].endswith(".json")


def test_manifest_records_errors_and_warnings(writer):
    a = writer.write("daily_summary", {"steps": 1})
    manifest = build_manifest(
        sync_date=date(2026, 5, 9),
        files=[a],
        errors=[{"data_type": "training_status", "reason": "endpoint 500"}],
        warnings=["body_battery returned empty list"],
        garmin_account_hash="sha256-redacted",
    )
    assert manifest["errors"] == [{"data_type": "training_status", "reason": "endpoint 500"}]
    assert manifest["warnings"] == ["body_battery returned empty list"]


def test_write_manifest_atomic(writer, tmp_path):
    a = writer.write("daily_summary", {"steps": 1})
    manifest = build_manifest(
        sync_date=date(2026, 5, 9),
        files=[a],
        errors=[],
        warnings=[],
        garmin_account_hash="sha256-redacted",
    )
    path = writer.write_manifest(manifest)
    assert path.is_file()
    assert path.name == "manifest.json"
    parsed = json.loads(path.read_text("utf-8"))
    assert parsed == manifest
    assert list(path.parent.glob("*.tmp")) == []
