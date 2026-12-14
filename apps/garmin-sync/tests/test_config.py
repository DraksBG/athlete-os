"""Phase 0 smoke tests for WorkerConfig.

define success criteria. Here it's:
- config loads without env vars (Phase 0 guarantee)
- env vars override defaults
- has_credentials / has_ingest report correctly
- token + raw dirs default under ~/.athleteos/
"""

from __future__ import annotations

from pathlib import Path

import pytest

from athleteos_garmin_sync.config import WorkerConfig


def _clear_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in (
        "GARMIN_EMAIL",
        "GARMIN_PASSWORD",
        "GARMINTOKENS",
        "ATHLETEOS_INGEST_URL",
        "ATHLETEOS_INGEST_KEY",
        "ATHLETEOS_RAW_DIR",
        "ATHLETEOS_LOG_LEVEL",
        "ATHLETEOS_SYNC_MODE",
    ):
        monkeypatch.delenv(key, raising=False)


def test_config_loads_without_env(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _clear_env(monkeypatch)
    monkeypatch.chdir(tmp_path)  # avoid picking up a stray .env

    cfg = WorkerConfig(_env_file=None)  # type: ignore[call-arg]

    assert cfg.garmin_email is None
    assert cfg.garmin_password is None
    assert cfg.has_credentials() is False
    assert cfg.has_ingest() is False
    assert str(cfg.garmin_tokens).endswith(".athleteos/garmin/tokens")
    assert str(cfg.raw_dir).endswith(".athleteos/garmin/raw")
    assert cfg.log_level == "info"
    assert cfg.sync_mode == "personal"


def test_config_env_overrides(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _clear_env(monkeypatch)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("GARMIN_EMAIL", "athlete@example.com")
    monkeypatch.setenv("GARMIN_PASSWORD", "hunter2hunter2")
    monkeypatch.setenv("ATHLETEOS_INGEST_URL", "https://example.com/api/ingest/garmin-personal")
    monkeypatch.setenv("ATHLETEOS_INGEST_KEY", "k" * 40)

    cfg = WorkerConfig(_env_file=None)  # type: ignore[call-arg]

    assert cfg.has_credentials() is True
    assert cfg.has_ingest() is True
    assert str(cfg.ingest_url).startswith("https://example.com/")


def test_fallback_token_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    _clear_env(monkeypatch)
    monkeypatch.chdir(tmp_path)
    cfg = WorkerConfig(_env_file=None)  # type: ignore[call-arg]
    assert str(cfg.fallback_token_dir()).endswith(".garminconnect")
