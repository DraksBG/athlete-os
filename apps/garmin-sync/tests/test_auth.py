"""Tests for the auth module.

Spec: docs/APP_PLAN.md §12.4–§12.5 (credential rules, token storage).
Design review (2026-05-09): MfaRequired exception, salted account hash,
status must distinguish tokens-present from verified.

Library reality (verified 2026-05-10): garminconnect 0.3.x routes MFA via a
`prompt_mfa` callback on the same `Garmin` instance — there is no usable
cross-process resume path. The CLI therefore stays in one process and
supplies a callback (file-polling or static).
"""

from __future__ import annotations

import hashlib
import threading
import time
from pathlib import Path
from typing import Any

import pytest

from athleteos_garmin_sync.auth import (
    AuthStatus,
    MfaRequired,
    WorkerAuthError,
    _mfa_code_path,
    account_hash_for,
    load_or_create_salt,
    login,
    logout,
    make_file_polling_mfa,
    make_static_mfa,
    status,
)
from athleteos_garmin_sync.config import WorkerConfig

# ----------------------------------------------------------------------------- helpers

def make_cfg(tmp_path: Path, *, has_creds: bool = True) -> WorkerConfig:
    cfg = WorkerConfig(
        GARMIN_EMAIL="me@example.com" if has_creds else None,
        GARMIN_PASSWORD="hunter2" if has_creds else None,  # noqa: S106 - test fixture
        GARMINTOKENS=str(tmp_path / "tokens"),
        ATHLETEOS_RAW_DIR=str(tmp_path / "raw"),
    )
    return cfg


class _FakeGarmin:
    """Stand-in for garminconnect.Garmin honoring the prompt_mfa contract."""

    def __init__(
        self,
        email: str,
        password: str,
        *,
        prompt_mfa: Any | None = None,
        ask_for_mfa: bool = False,
        login_raises: BaseException | None = None,
        full_name: str = "Test User",
    ) -> None:
        self.email = email
        self.password = password
        self.prompt_mfa = prompt_mfa
        self._ask_for_mfa = ask_for_mfa
        self._login_raises = login_raises
        self._full_name = full_name
        self.calls: list[str] = []
        self.tokenstore_arg: str | None = None
        self.received_code: str | None = None

    def login(self, /, tokenstore: str | None = None) -> tuple[Any, Any]:
        self.calls.append("login")
        self.tokenstore_arg = tokenstore
        if self._login_raises is not None:
            raise self._login_raises
        if self._ask_for_mfa:
            if self.prompt_mfa is None:
                raise RuntimeError("MFA Required but no prompt_mfa mechanism supplied")
            self.received_code = self.prompt_mfa()
        if tokenstore:
            Path(tokenstore).mkdir(parents=True, exist_ok=True)
            (Path(tokenstore) / "oauth1_token.json").write_text("{}", encoding="utf-8")
        return None, None

    def get_full_name(self) -> str:
        self.calls.append("get_full_name")
        return self._full_name

    def logout(self) -> None:
        self.calls.append("logout")


# ----------------------------------------------------------------------------- account hash

def test_load_or_create_salt_persists(tmp_path: Path) -> None:
    salt_path = tmp_path / "account_salt"
    s1 = load_or_create_salt(salt_path)
    s2 = load_or_create_salt(salt_path)
    assert s1 == s2
    assert len(s1) >= 32


def test_account_hash_is_salted_and_normalized(tmp_path: Path) -> None:
    salt_path = tmp_path / "account_salt"
    h1 = account_hash_for("Me@Example.com", salt_path=salt_path)
    h2 = account_hash_for("me@example.com", salt_path=salt_path)
    assert h1 == h2  # case + whitespace normalization
    raw = hashlib.sha256(b"me@example.com").hexdigest()
    assert h1 != raw  # salted, not the raw sha256


# ----------------------------------------------------------------------------- login

def test_login_with_creds_persists_tokens(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = make_cfg(tmp_path)
    fake_holder: dict[str, _FakeGarmin] = {}

    def _factory(email: str, password: str, *, prompt_mfa: Any | None = None) -> _FakeGarmin:
        f = _FakeGarmin(email, password, prompt_mfa=prompt_mfa)
        fake_holder["fake"] = f
        return f

    monkeypatch.setattr("athleteos_garmin_sync.auth._build_client", _factory)
    res = login(cfg)
    fake = fake_holder["fake"]
    assert res.tokens_present is True
    assert res.verified is True
    assert (cfg.garmin_tokens / "oauth1_token.json").is_file()
    assert fake.calls == ["login", "get_full_name"]
    assert fake.tokenstore_arg == str(cfg.garmin_tokens)


def test_login_missing_credentials_raises(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path, has_creds=False)
    with pytest.raises(WorkerAuthError) as exc:
        login(cfg)
    assert "credentials" in str(exc.value).lower()


def test_login_uses_static_mfa_callback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = make_cfg(tmp_path)
    fake_holder: dict[str, _FakeGarmin] = {}

    def _factory(email: str, password: str, *, prompt_mfa: Any | None = None) -> _FakeGarmin:
        f = _FakeGarmin(email, password, prompt_mfa=prompt_mfa, ask_for_mfa=True)
        fake_holder["fake"] = f
        return f

    monkeypatch.setattr("athleteos_garmin_sync.auth._build_client", _factory)

    res = login(cfg, prompt_mfa=make_static_mfa("123456"))
    fake = fake_holder["fake"]
    assert fake.received_code == "123456"
    assert res.tokens_present is True
    assert res.verified is True


def test_login_without_callback_raises_mfa_required_when_library_asks(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = make_cfg(tmp_path)

    def _factory(email: str, password: str, *, prompt_mfa: Any | None = None) -> _FakeGarmin:
        return _FakeGarmin(email, password, prompt_mfa=prompt_mfa, ask_for_mfa=True)

    monkeypatch.setattr("athleteos_garmin_sync.auth._build_client", _factory)

    with pytest.raises(MfaRequired):
        login(cfg)  # no prompt_mfa supplied


def test_login_failure_wraps_as_worker_auth_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = make_cfg(tmp_path)

    def _factory(email: str, password: str, *, prompt_mfa: Any | None = None) -> _FakeGarmin:
        return _FakeGarmin(
            email,
            password,
            prompt_mfa=prompt_mfa,
            login_raises=RuntimeError("boom"),
        )

    monkeypatch.setattr("athleteos_garmin_sync.auth._build_client", _factory)
    with pytest.raises(WorkerAuthError) as exc:
        login(cfg)
    assert "hunter2" not in str(exc.value)
    assert "me@example.com" not in str(exc.value)


# ----------------------------------------------------------------------------- mfa callbacks

def test_static_mfa_returns_code() -> None:
    cb = make_static_mfa("000000")
    assert cb() == "000000"


def test_file_polling_mfa_returns_code_and_deletes_file(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    code_path = _mfa_code_path(cfg)
    code_path.parent.mkdir(parents=True, exist_ok=True)
    code_path.write_text("424242\n", encoding="utf-8")

    cb = make_file_polling_mfa(cfg, timeout_s=2.0, poll_interval_s=0.05)
    assert cb() == "424242"
    assert not code_path.exists()


def test_file_polling_mfa_waits_for_late_arrival(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    code_path = _mfa_code_path(cfg)
    code_path.parent.mkdir(parents=True, exist_ok=True)

    def _writer() -> None:
        time.sleep(0.2)
        code_path.write_text("131313", encoding="utf-8")

    threading.Thread(target=_writer, daemon=True).start()
    cb = make_file_polling_mfa(cfg, timeout_s=2.0, poll_interval_s=0.05)
    assert cb() == "131313"
    assert not code_path.exists()


def test_file_polling_mfa_times_out(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    cb = make_file_polling_mfa(cfg, timeout_s=0.3, poll_interval_s=0.05)
    with pytest.raises(WorkerAuthError) as exc:
        cb()
    assert "timeout" in str(exc.value).lower()


def test_file_polling_mfa_ignores_empty_file(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    code_path = _mfa_code_path(cfg)
    code_path.parent.mkdir(parents=True, exist_ok=True)
    code_path.write_text("   \n", encoding="utf-8")

    def _writer() -> None:
        time.sleep(0.2)
        code_path.write_text("777777", encoding="utf-8")

    threading.Thread(target=_writer, daemon=True).start()
    cb = make_file_polling_mfa(cfg, timeout_s=2.0, poll_interval_s=0.05)
    assert cb() == "777777"


# ----------------------------------------------------------------------------- status

def test_status_no_tokens(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    s = status(cfg, verify=False)
    assert isinstance(s, AuthStatus)
    assert s.tokens_present is False
    assert s.verified is False
    assert s.full_name is None


def test_status_with_tokens_unverified(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    cfg.garmin_tokens.mkdir(parents=True)
    (cfg.garmin_tokens / "oauth1_token.json").write_text("{}", encoding="utf-8")
    s = status(cfg, verify=False)
    assert s.tokens_present is True
    assert s.verified is False  # we did not call the API


def test_status_verified_uses_tokens_only(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    cfg = make_cfg(tmp_path)
    cfg.garmin_tokens.mkdir(parents=True)
    (cfg.garmin_tokens / "oauth1_token.json").write_text("{}", encoding="utf-8")
    fake_holder: dict[str, _FakeGarmin] = {}

    def _factory(email: str, password: str, *, prompt_mfa: Any | None = None) -> _FakeGarmin:
        f = _FakeGarmin(email, password, prompt_mfa=prompt_mfa)
        fake_holder["fake"] = f
        return f

    monkeypatch.setattr("athleteos_garmin_sync.auth._build_client", _factory)
    s = status(cfg, verify=True)
    fake = fake_holder["fake"]
    assert s.tokens_present is True
    assert s.verified is True
    assert s.full_name == "Test User"
    # status verification should reuse tokens, not perform a fresh login.
    assert fake.tokenstore_arg == str(cfg.garmin_tokens)


# ----------------------------------------------------------------------------- logout

def test_logout_removes_token_dir(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    cfg.garmin_tokens.mkdir(parents=True)
    (cfg.garmin_tokens / "oauth1_token.json").write_text("{}", encoding="utf-8")
    logout(cfg)
    assert not cfg.garmin_tokens.exists()


def test_logout_is_noop_when_no_tokens(tmp_path: Path) -> None:
    cfg = make_cfg(tmp_path)
    logout(cfg)  # must not raise
