"""Garmin raw snapshot writer.

Spec: docs/APP_PLAN.md §12.6 layout, §12.7 manifest.

minimum to satisfy Phase 1 and the test contract. No async,
no compression, no upload — those land in Phase 2+.

Design review (2026-05-09): atomic .tmp + rename so a half-written JSON
never lands in the manifest contract that Phase 2 ingest will read.
"""

from __future__ import annotations

import hashlib
import json
import os
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any

JsonValue = dict[str, Any] | list[Any] | str | int | float | bool | None


@dataclass(frozen=True)
class SnapshotFile:
    """One raw JSON file persisted under the day directory.

    `type` is the canonical data-type identifier (e.g. "daily_summary",
    "activity_details/12345"). `path` is relative to the day directory so the
    manifest stays portable when the user rsyncs `~/.athleteos/garmin/raw`.
    """

    type: str
    path: str
    sha256: str


def _kebab(name: str) -> str:
    return name.replace("_", "-")


def _serialize(payload: JsonValue) -> bytes:
    """Deterministic JSON bytes — sorted keys, UTF-8, indented for readability."""
    text = json.dumps(payload, indent=2, sort_keys=True, default=str, ensure_ascii=False)
    return text.encode("utf-8")


def _atomic_write(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + ".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, target)


class SnapshotWriter:
    """Persist Garmin payloads under `<raw_dir>/<YYYY>/<MM>/<DD>/`."""

    def __init__(self, *, raw_dir: Path, sync_date: date) -> None:
        self._day_dir = (
            Path(raw_dir)
            / f"{sync_date.year:04d}"
            / f"{sync_date.month:02d}"
            / f"{sync_date.day:02d}"
        )
        self._sync_date = sync_date

    @property
    def day_dir(self) -> Path:
        return self._day_dir

    def write(self, data_type: str, payload: JsonValue) -> SnapshotFile:
        filename = f"{_kebab(data_type)}.json"
        target = self._day_dir / filename
        data = _serialize(payload)
        _atomic_write(target, data)
        return SnapshotFile(
            type=data_type,
            path=filename,
            sha256=hashlib.sha256(data).hexdigest(),
        )

    def write_activity_detail(self, activity_id: str, payload: JsonValue) -> SnapshotFile:
        rel_path = f"activity-details/{activity_id}.json"
        target = self._day_dir / rel_path
        data = _serialize(payload)
        _atomic_write(target, data)
        return SnapshotFile(
            type=f"activity_details/{activity_id}",
            path=rel_path,
            sha256=hashlib.sha256(data).hexdigest(),
        )

    def write_activity_summary(self, activity_id: str, payload: JsonValue) -> SnapshotFile:
        """Write the rich per-activity summary (from `get_activity(id)`).

        Stored under data_type `activity_summary/<id>` so the web normalizer
        can match snapshots back to activity rows by `external_id`.
        """
        rel_path = f"activity-summary/{activity_id}.json"
        target = self._day_dir / rel_path
        data = _serialize(payload)
        _atomic_write(target, data)
        return SnapshotFile(
            type=f"activity_summary/{activity_id}",
            path=rel_path,
            sha256=hashlib.sha256(data).hexdigest(),
        )

    def write_manifest(self, manifest: dict[str, Any]) -> Path:
        target = self._day_dir / "manifest.json"
        _atomic_write(target, _serialize(manifest))
        return target


MANIFEST_SCHEMA_VERSION = 1


def build_manifest(
    *,
    sync_date: date,
    files: Iterable[SnapshotFile],
    errors: list[dict[str, Any]],
    warnings: list[str],
    garmin_account_hash: str,
) -> dict[str, Any]:
    """Manifest shape per docs/APP_PLAN.md §12.7. The web app reads this in Phase 2.

    `schema_version` is bumped whenever the manifest's external contract
    changes — Phase 2 ingest validates it (design review, 2026-05-09).
    """
    return {
        "schema_version": MANIFEST_SCHEMA_VERSION,
        "source": "python-garminconnect",
        "sync_date": sync_date.isoformat(),
        "fetched_at": datetime.now(UTC).isoformat().replace("+00:00", "Z"),
        "garmin_account_hash": garmin_account_hash,
        "files": [{"type": f.type, "path": f.path, "sha256": f.sha256} for f in files],
        "errors": errors,
        "warnings": warnings,
    }
