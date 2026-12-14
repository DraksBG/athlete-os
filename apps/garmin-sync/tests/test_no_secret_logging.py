"""Discipline test: doctor output must never expose secret values.

Per docs/APP_PLAN.md §31.2 and §7.2 — never log Garmin password / ingest key.
"""

from __future__ import annotations

import pytest
from typer.testing import CliRunner

from athleteos_garmin_sync.cli import app

SECRET_VALUES = {
    "GARMIN_EMAIL": "athlete@example.com",
    "GARMIN_PASSWORD": "hunter2hunter2-very-secret",
    "ATHLETEOS_INGEST_KEY": "ingestkey" * 5,
}


def test_doctor_does_not_leak_secrets(monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    monkeypatch.chdir(tmp_path)
    for key, value in SECRET_VALUES.items():
        monkeypatch.setenv(key, value)

    runner = CliRunner()
    result = runner.invoke(app, ["doctor"])

    assert result.exit_code == 0, result.output
    for value in SECRET_VALUES.values():
        # Email is allowed to appear; password and ingest key must NOT.
        if "@" in value:
            continue
        assert value not in result.output, (
            f"doctor leaked a secret. Found: {value} in output:\n{result.output}"
        )
