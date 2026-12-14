"""Garmin auth: login / status / logout.

Spec: docs/APP_PLAN.md §12.4 (credential rules), §12.5 (token storage).
Design review (2026-05-09):
  - MfaRequired exception is preferable to letting the library prompt on stdin.
  - status() must distinguish tokens-present from verified.
  - Account hash must be salted; raw sha256(email) is too easy to guess.
  - Drop speculative WorkerAuthError fields (http_status) — add when used.

function-first; no class wrapping the Garmin client.
"""

from __future__ import annotations

import hashlib
import secrets
import shutil
import sys
import time
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .config import WorkerConfig


class WorkerAuthError(RuntimeError):
    """Raised when login fails for a reason that is not MFA. Never carries credentials."""


class MfaRequired(RuntimeError):
    """Raised when the library asks for an MFA code but no `prompt_mfa` was supplied.

    In normal use the CLI passes a file-polling or static `prompt_mfa` callback
    so this is rarely raised — it exists for diagnostics and for sync paths
    that must never block (launchd / cron).
    """

    def __init__(self, client_state: Any = None) -> None:
        super().__init__(
            "MFA required — re-run `athleteos-garmin auth login` with --mfa-code "
            "or write the code to <token_dir>/../mfa_code.txt."
        )
        self.client_state = client_state


@dataclass(frozen=True)
class AuthStatus:
    tokens_present: bool
    verified: bool
    full_name: str | None
    token_dir: Path


def _build_client(
    email: str,
    password: str,
    *,
    prompt_mfa: Callable[[], str] | None = None,
) -> Any:
    """Constructed lazily so unit tests can monkeypatch this symbol.

    `prompt_mfa` is the callback the library invokes when widget/portal login
    paths reach the MFA challenge. We pass it through unchanged.
    """
    from garminconnect import Garmin  # local import keeps test scope clean

    return Garmin(email, password, prompt_mfa=prompt_mfa)


def _mfa_code_path(cfg: WorkerConfig) -> Path:
    """Sentinel file polled by the file-based MFA callback.

    Lives next to tokens; deleted as soon as the code is consumed so leftover
    codes from a prior aborted run never get reused silently.
    """
    return cfg.garmin_tokens.parent / "mfa_code.txt"


def make_file_polling_mfa(
    cfg: WorkerConfig,
    *,
    timeout_s: float = 600.0,
    poll_interval_s: float = 1.0,
    log: Callable[[str], None] | None = None,
) -> Callable[[], str]:
    """Build a `prompt_mfa` callback that polls `<token_dir>/../mfa_code.txt`.

    The library invokes this callback once when MFA is requested. It blocks the
    login process until the code file shows up, returns the code, and deletes
    the file so the next sync run never reuses a stale code.
    """
    code_path = _mfa_code_path(cfg)
    log_fn = log or (lambda msg: print(msg, file=sys.stderr, flush=True))  # noqa: T201

    def _prompt() -> str:
        code_path.parent.mkdir(parents=True, exist_ok=True)
        log_fn(
            f"[mfa] Garmin asked for the 6-digit code. Write it to {code_path} "
            f"(plain text, no newline needed). Polling every {poll_interval_s:.0f}s "
            f"for up to {int(timeout_s)}s."
        )
        deadline = time.monotonic() + timeout_s
        while time.monotonic() < deadline:
            if code_path.is_file():
                code = code_path.read_text(encoding="utf-8").strip()
                if code:
                    code_path.unlink(missing_ok=True)
                    log_fn("[mfa] Code received, completing login.")
                    return code
            time.sleep(poll_interval_s)
        raise WorkerAuthError(
            f"MFA timeout: no code written to {code_path} in {int(timeout_s)}s."
        )

    return _prompt


def make_static_mfa(code: str) -> Callable[[], str]:
    """Single-shot callback used when the user supplied `--mfa-code` upfront."""

    def _prompt() -> str:
        return code

    return _prompt


def _salt_path(cfg: WorkerConfig) -> Path:
    # Sit alongside tokens — same parent, same lifecycle, never committed.
    return cfg.garmin_tokens.parent / "account_salt"


def load_or_create_salt(salt_path: Path) -> bytes:
    """Load 32-byte salt from disk; create on first call. Persisted hex-encoded.

    The caller is responsible for the privacy of `salt_path` — we keep it in the
    same parent dir as the token store, which is local-only and gitignored.
    """
    if salt_path.is_file():
        return bytes.fromhex(salt_path.read_text("utf-8").strip())
    salt_path.parent.mkdir(parents=True, exist_ok=True)
    salt = secrets.token_bytes(32)
    salt_path.write_text(salt.hex(), encoding="utf-8")
    return salt


def account_hash_for(email: str, *, salt_path: Path) -> str:
    """SHA-256 of `<salt>:<normalized email>` — gives the manifest a stable
    account identifier without leaking the email itself.
    """
    salt = load_or_create_salt(salt_path)
    normalized = email.strip().lower().encode("utf-8")
    h = hashlib.sha256()
    h.update(salt)
    h.update(b":")
    h.update(normalized)
    return h.hexdigest()


def _ensure_credentials(cfg: WorkerConfig) -> tuple[str, str]:
    if not cfg.has_credentials():
        raise WorkerAuthError(
            "Garmin credentials not configured. Set GARMIN_EMAIL and GARMIN_PASSWORD "
            "in apps/garmin-sync/.env, then re-run `auth login`."
        )
    assert cfg.garmin_email and cfg.garmin_password  # narrow for type-checker
    return cfg.garmin_email, cfg.garmin_password


def _login_with_token_only(cfg: WorkerConfig) -> Any:
    """Re-create a Garmin client using cached tokens (no password)."""
    # garminconnect 0.3.x accepts an empty email/password and reads the tokenstore
    # we point it at via `login(tokenstore=...)`.
    client = _build_client("", "", prompt_mfa=None)
    client.login(tokenstore=str(cfg.garmin_tokens))
    return client


def login(
    cfg: WorkerConfig,
    *,
    prompt_mfa: Callable[[], str] | None = None,
) -> AuthStatus:
    """Email+password login that persists tokens to `cfg.garmin_tokens`.

    The library tries five login strategies in order. The mobile ones may 429,
    but `widget+cffi` and `portal+*` typically still get through to the MFA
    challenge. When the library hits MFA, it invokes `prompt_mfa()` to obtain
    the 6-digit code emailed by Garmin.

    If `prompt_mfa` is None and MFA is requested, we raise `MfaRequired` so
    the caller can decide what to do (CLI re-runs with `--mfa-code`).
    """
    email, password = _ensure_credentials(cfg)
    cfg.garmin_tokens.mkdir(parents=True, exist_ok=True)
    client = _build_client(email, password, prompt_mfa=prompt_mfa)
    try:
        client.login(tokenstore=str(cfg.garmin_tokens))
    except WorkerAuthError:
        raise
    except Exception as exc:  # noqa: BLE001 — wrap & strip credential leaks
        msg = str(exc)
        if "MFA Required" in msg or "no prompt_mfa mechanism" in msg:
            raise MfaRequired(client_state=None) from None
        raise WorkerAuthError(f"Garmin login failed: {type(exc).__name__}") from None

    # Verify the token by calling a cheap endpoint.
    try:
        full_name = client.get_full_name()
    except Exception:  # noqa: BLE001
        full_name = None

    return AuthStatus(
        tokens_present=_tokens_present(cfg.garmin_tokens),
        verified=full_name is not None,
        full_name=full_name,
        token_dir=cfg.garmin_tokens,
    )


def status(cfg: WorkerConfig, *, verify: bool = False) -> AuthStatus:
    """Inspect the token store. With `verify=True` we also touch the API."""
    present = _tokens_present(cfg.garmin_tokens)
    if not present or not verify:
        return AuthStatus(
            tokens_present=present,
            verified=False,
            full_name=None,
            token_dir=cfg.garmin_tokens,
        )
    try:
        client = _login_with_token_only(cfg)
        full_name = client.get_full_name()
    except Exception:  # noqa: BLE001
        return AuthStatus(
            tokens_present=True,
            verified=False,
            full_name=None,
            token_dir=cfg.garmin_tokens,
        )
    return AuthStatus(
        tokens_present=True,
        verified=True,
        full_name=full_name,
        token_dir=cfg.garmin_tokens,
    )


def logout(cfg: WorkerConfig) -> None:
    """Remove the local token directory. Idempotent — no-op when nothing is cached."""
    if cfg.garmin_tokens.exists():
        shutil.rmtree(cfg.garmin_tokens)


def _tokens_present(token_dir: Path) -> bool:
    if not token_dir.is_dir():
        return False
    return any(token_dir.iterdir())
