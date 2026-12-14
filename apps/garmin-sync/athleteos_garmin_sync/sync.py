"""Sync orchestration for the Phase 1 P0 endpoint set.

Spec: docs/APP_PLAN.md §13.1 (P0 data) and §12.6 (raw layout).
Design review (2026-05-09):
  - Endpoint→filename pairs are a single source of truth.
  - Activity details are opt-in and capped to avoid throttling.
  - Manifest is partial-tolerant — endpoints that fail go in `errors[]`.

serial sync is enough for personal use; no asyncio yet.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

from .auth import _login_with_token_only, account_hash_for
from .config import WorkerConfig
from .snapshots import SnapshotFile, SnapshotWriter, build_manifest

log = logging.getLogger(__name__)


# (canonical_data_type, garmin_method_name, args-fn(cdate))
P0_ENDPOINTS: Sequence[tuple[str, str, Callable[[str], tuple[Any, ...]]]] = (
    ("daily_summary", "get_user_summary", lambda d: (d,)),
    ("hrv", "get_hrv_data", lambda d: (d,)),
    ("sleep", "get_sleep_data", lambda d: (d,)),
    ("stress", "get_all_day_stress", lambda d: (d,)),
    ("body_battery", "get_body_battery", lambda d: (d, d)),
    ("training_readiness", "get_morning_training_readiness", lambda d: (d,)),
    ("training_status", "get_training_status", lambda d: (d,)),
    ("max_metrics", "get_max_metrics", lambda d: (d,)),
    ("activities", "get_activities_fordate", lambda d: (d,)),
)


@dataclass(frozen=True)
class SyncResult:
    snapshot_dir: Path
    file_count: int
    error_count: int


def _connect(cfg: WorkerConfig) -> Any:
    """Construct an authenticated Garmin client from the cached tokens."""
    return _login_with_token_only(cfg)


def _activity_ids(payload: Any) -> list[str]:
    """`get_activities_fordate` returns either a list of activity dicts directly
    or an envelope {"ActivitiesForDay": {"payload": [...]}}. Be permissive.
    """
    candidates: list[Any] = []
    if isinstance(payload, list):
        candidates = payload
    elif isinstance(payload, dict):
        envelope = payload.get("ActivitiesForDay")
        if isinstance(envelope, dict):
            inner = envelope.get("payload")
            if isinstance(inner, list):
                candidates = inner
    ids: list[str] = []
    for item in candidates:
        if not isinstance(item, dict):
            continue
        aid = item.get("activityId")
        if aid is not None:
            ids.append(str(aid))
    return ids


def sync_today(
    cfg: WorkerConfig,
    *,
    today: date | None = None,
    with_details: bool = False,
    max_details: int = 10,
) -> SyncResult:
    """Fetch the Phase 1 P0 endpoints for `today` and persist to disk.

    Args:
        cfg: worker config (token store + raw dir).
        today: defaults to today's local date.
        with_details: when True, also fetch `get_activity_details` for each
            activity, capped at `max_details`.
        max_details: hard cap on per-activity detail fetches per sync.

    Returns:
        SyncResult with the day directory, total file count, and how many
        endpoints failed (recorded in the manifest's `errors[]`).
    """
    today = today or date.today()
    cdate = today.isoformat()

    client = _connect(cfg)

    writer = SnapshotWriter(raw_dir=cfg.raw_dir, sync_date=today)
    files: list[SnapshotFile] = []
    errors: list[dict[str, Any]] = []
    warnings: list[str] = []

    activities_payload: Any = None
    for data_type, method_name, args_for in P0_ENDPOINTS:
        method = getattr(client, method_name, None)
        if method is None:
            errors.append({"data_type": data_type, "reason": f"missing method {method_name}"})
            continue
        try:
            payload = method(*args_for(cdate))
        except Exception as exc:  # noqa: BLE001 — partial-tolerant by design
            log.warning("endpoint %s failed: %s", data_type, type(exc).__name__)
            errors.append({"data_type": data_type, "reason": type(exc).__name__})
            continue
        files.append(writer.write(data_type, payload))
        if data_type == "activities":
            activities_payload = payload

    detail_ids: list[str] = []
    if with_details and activities_payload is not None:
        detail_ids = _activity_ids(activities_payload)[:max_details]

    for aid in detail_ids:
        try:
            payload = client.get_activity_details(aid)
        except Exception as exc:  # noqa: BLE001
            log.warning("activity detail %s failed: %s", aid, type(exc).__name__)
            errors.append({"data_type": f"activity_details/{aid}", "reason": type(exc).__name__})
            continue
        files.append(writer.write_activity_detail(aid, payload))

    # Per-activity summary fetch — `get_activity(id)` returns the rich
    # summaryDTO (maxHR / power / training_load / TE) that the daily
    # `get_activities_fordate` endpoint omits. Capped under the same
    # `max_details` budget to keep rate-limit exposure predictable.
    summary_ids: list[str] = []
    if with_details and activities_payload is not None:
        summary_ids = _activity_ids(activities_payload)[:max_details]
    for aid in summary_ids:
        try:
            payload = client.get_activity(aid)
        except Exception as exc:  # noqa: BLE001
            log.warning("activity summary %s failed: %s", aid, type(exc).__name__)
            errors.append({"data_type": f"activity_summary/{aid}", "reason": type(exc).__name__})
            continue
        files.append(writer.write_activity_summary(aid, payload))

    if cfg.garmin_email is None:
        warnings.append("garmin_email missing — account_hash uses empty input")
        email_for_hash = ""
    else:
        email_for_hash = cfg.garmin_email
    account_hash = account_hash_for(
        email_for_hash,
        salt_path=cfg.garmin_tokens.parent / "account_salt",
    )

    manifest = build_manifest(
        sync_date=today,
        files=files,
        errors=errors,
        warnings=warnings,
        garmin_account_hash=account_hash,
    )
    writer.write_manifest(manifest)

    return SyncResult(
        snapshot_dir=writer.day_dir,
        file_count=len(files),
        error_count=len(errors),
    )
