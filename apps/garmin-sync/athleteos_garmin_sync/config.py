"""Worker configuration loaded from environment variables.

minimum config that proves Phase 0 works. We add fields
only when a phase actually needs them.
"""

from __future__ import annotations

from pathlib import Path

from pydantic import Field, HttpUrl, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _expand(p: str) -> Path:
    return Path(p).expanduser()


class WorkerConfig(BaseSettings):
    """Resolved at startup. Missing-but-optional values are reported by `doctor`,
    not raised, so the worker can be inspected before it has Garmin credentials.
    """

    # Garmin credentials — optional at config-load time; required at sync time.
    garmin_email: str | None = Field(default=None, alias="GARMIN_EMAIL")
    garmin_password: str | None = Field(default=None, alias="GARMIN_PASSWORD")

    # Token directory: prefer AthleteOS path, fall back to the python-garminconnect default.
    garmin_tokens: Path = Field(
        default_factory=lambda: _expand("~/.athleteos/garmin/tokens"),
        alias="GARMINTOKENS",
    )

    # Ingest target.
    ingest_url: HttpUrl | None = Field(default=None, alias="ATHLETEOS_INGEST_URL")
    ingest_key: str | None = Field(default=None, alias="ATHLETEOS_INGEST_KEY")

    # Local raw snapshot storage.
    raw_dir: Path = Field(
        default_factory=lambda: _expand("~/.athleteos/garmin/raw"),
        alias="ATHLETEOS_RAW_DIR",
    )

    log_level: str = Field(default="info", alias="ATHLETEOS_LOG_LEVEL")
    sync_mode: str = Field(default="personal", alias="ATHLETEOS_SYNC_MODE")

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @field_validator("garmin_tokens", "raw_dir", mode="before")
    @classmethod
    def _expand_home(cls, v: str | Path) -> Path:
        """Pydantic doesn't expand `~` for env-supplied Paths; we do.

        Without this, a `.env` line like `GARMINTOKENS=~/.athleteos/garmin/tokens`
        leaves the literal tilde in the path, which silently breaks any sibling
        path we derive (mfa_code.txt, account_salt, etc.).
        """
        return Path(v).expanduser() if not isinstance(v, Path) else v.expanduser()

    def has_credentials(self) -> bool:
        return bool(self.garmin_email and self.garmin_password)

    def has_ingest(self) -> bool:
        return bool(self.ingest_url and self.ingest_key)

    def fallback_token_dir(self) -> Path:
        """python-garminconnect's historical default. We accept it for compatibility."""
        return _expand("~/.garminconnect")
