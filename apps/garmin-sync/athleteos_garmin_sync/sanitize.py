"""Sanitize a live Garmin raw-snapshot day for use as a committed test fixture.

Spec: Phase-2 design review 2026-05-10 — never commit raw Garmin payloads with PII.
We strip / replace numeric user IDs and any name fragments that appeared in
URL strings, then recompute every file's sha256 and rewrite the manifest.

Outputs:
  <target>/manifest.json
  <target>/<one-file-per-data-type>.json
  <target>/body.json   — the canonical wire body the worker would POST

The body.json is the round-trip artifact for `apps/web/tests/integration`.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Iterable
from datetime import date
from pathlib import Path
from typing import Any

from .upload import PendingDay, build_payload, serialize_body

REDACTED_USER_ID = 99999999
REDACTED_ACCOUNT_HASH = "deadbeef" * 8
REDACTED_NAME_FRAGMENTS: dict[str, str] = {"A.Athlete": "Test.Owner"}

USER_ID_KEYS = {
    "userProfileId",
    "userProfilePk",
    "userProfilePK",
    "userId",
    "userDailySummaryId",
}


def _redact(node: Any) -> Any:
    if isinstance(node, dict):
        return {k: REDACTED_USER_ID if k in USER_ID_KEYS else _redact(v) for k, v in node.items()}
    if isinstance(node, list):
        return [_redact(v) for v in node]
    if isinstance(node, str):
        out = node
        for needle, replacement in REDACTED_NAME_FRAGMENTS.items():
            out = out.replace(needle, replacement)
        return out
    return node


def _serialize(payload: Any) -> bytes:
    return json.dumps(payload, indent=2, sort_keys=True, ensure_ascii=False).encode("utf-8")


def _files_from_source_manifest(manifest: dict[str, Any]) -> Iterable[dict[str, Any]]:
    for entry in manifest.get("files", []):
        yield {"type": entry["type"], "path": entry["path"], "sha256": entry["sha256"]}


def sanitize_day(*, source_dir: Path, target_dir: Path) -> dict[str, Any]:
    """Read source_dir/* JSON files, redact, recompute hashes, write to target_dir."""
    target_dir.mkdir(parents=True, exist_ok=True)
    source_manifest = json.loads((source_dir / "manifest.json").read_text(encoding="utf-8"))
    new_files: list[dict[str, Any]] = []

    for entry in _files_from_source_manifest(source_manifest):
        rel = entry["path"]
        original = json.loads((source_dir / rel).read_text(encoding="utf-8"))
        redacted = _redact(original)
        body = _serialize(redacted)
        target_path = target_dir / rel
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_bytes(body)
        new_files.append(
            {"type": entry["type"], "path": rel, "sha256": hashlib.sha256(body).hexdigest()},
        )

    new_manifest = {
        "schema_version": source_manifest.get("schema_version", 1),
        "source": source_manifest.get("source", "python-garminconnect"),
        "sync_date": source_manifest["sync_date"],
        "fetched_at": source_manifest["fetched_at"],
        "garmin_account_hash": REDACTED_ACCOUNT_HASH,
        "files": new_files,
        "errors": source_manifest.get("errors", []),
        "warnings": source_manifest.get("warnings", []),
    }
    (target_dir / "manifest.json").write_bytes(_serialize(new_manifest))

    sync_date = date.fromisoformat(new_manifest["sync_date"])
    pending = PendingDay(day_dir=target_dir, sync_date=sync_date, manifest=new_manifest)
    payload = build_payload(pending)
    body_bytes = serialize_body(payload)
    (target_dir / "body.json").write_bytes(body_bytes)

    return new_manifest
