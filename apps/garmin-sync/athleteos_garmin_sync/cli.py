"""CLI entry point for the AthleteOS Garmin sync worker.

Phase 0: `doctor`.
Phase 1: `auth login/status/logout` and `sync today`.

only what's needed for the current phase. `sync date` / `range` /
`backfill` land when Phase 2 ingest needs them.
"""

from __future__ import annotations

from pathlib import Path

import typer
from rich.console import Console
from rich.table import Table

from . import auth as auth_mod
from . import sanitize as sanitize_mod
from . import sync as sync_mod
from . import upload as upload_mod
from .config import WorkerConfig

app = typer.Typer(
    no_args_is_help=True,
    add_completion=False,
    help="AthleteOS personal Garmin sync worker.",
)
console = Console()


def _redact(value: str | None) -> str:
    if not value:
        return "[red]not set[/red]"
    if len(value) <= 4:
        return "[yellow]<redacted>[/yellow]"
    return f"[green]<redacted: …{value[-4:]}>[/green]"


@app.command()
def doctor() -> None:
    """Check env, token paths, and ingest connectivity readiness.

    Never prints credentials. Exits 0 even if optional values are missing —
    this command is for inspection.
    """
    cfg = WorkerConfig()

    table = Table(title="AthleteOS Garmin Sync — Doctor", show_header=True)
    table.add_column("Check", style="bold")
    table.add_column("Value", overflow="fold")

    table.add_row("GARMIN_EMAIL", _redact(cfg.garmin_email))
    table.add_row("GARMIN_PASSWORD", _redact(cfg.garmin_password))
    table.add_row("GARMINTOKENS", str(cfg.garmin_tokens))
    token_dir_status = "yes" if cfg.garmin_tokens.exists() else "no (will be created)"
    ingest_url_value = str(cfg.ingest_url) if cfg.ingest_url else "[red]not set[/red]"
    table.add_row("Token dir exists", token_dir_status)
    table.add_row("Fallback token dir", str(cfg.fallback_token_dir()))
    table.add_row("ATHLETEOS_INGEST_URL", ingest_url_value)
    table.add_row("ATHLETEOS_INGEST_KEY", _redact(cfg.ingest_key))
    table.add_row("ATHLETEOS_RAW_DIR", str(cfg.raw_dir))
    table.add_row("Raw dir exists", "yes" if cfg.raw_dir.exists() else "no (will be created)")
    table.add_row("Log level", cfg.log_level)
    table.add_row("Sync mode", cfg.sync_mode)

    console.print(table)

    if not cfg.has_credentials():
        console.print(
            "\n[yellow]GARMIN_EMAIL / GARMIN_PASSWORD are missing.[/yellow] "
            "This is fine for Phase 0; required from Phase 1 onward."
        )
    if not cfg.has_ingest():
        console.print(
            "[yellow]Ingest URL / key are missing.[/yellow] "
            "Required from Phase 2 onward (web app exposes /api/ingest/garmin-personal)."
        )

    console.print("\n[bold green]doctor: ok[/bold green]")


auth_app = typer.Typer(no_args_is_help=True, help="Login / status / logout (Garmin Connect).")
sync_app = typer.Typer(no_args_is_help=True, help="Sync raw Garmin snapshots to local disk.")
upload_app = typer.Typer(no_args_is_help=True, help="Upload raw snapshots to AthleteOS ingest.")
app.add_typer(auth_app, name="auth")
app.add_typer(sync_app, name="sync")
app.add_typer(upload_app, name="upload")


def _print_status(s: auth_mod.AuthStatus) -> None:
    table = Table(show_header=False)
    table.add_column("k", style="bold")
    table.add_column("v")
    table.add_row("Token dir", str(s.token_dir))
    table.add_row("Tokens present", "yes" if s.tokens_present else "no")
    table.add_row("Verified with Garmin", "yes" if s.verified else "no")
    table.add_row("Account name", s.full_name or "[dim](not verified)[/dim]")
    console.print(table)


@auth_app.command("login")
def auth_login(
    mfa_code: str = typer.Option(
        "",
        "--mfa-code",
        help="Provide the 6-digit code upfront (skips the polling wait).",
    ),
    mfa_timeout_s: int = typer.Option(
        600,
        "--mfa-timeout",
        min=10,
        max=1800,
        help="Seconds to wait for an MFA code file before giving up.",
    ),
) -> None:
    """Email + password login. Single-session MFA via file polling.

    The library tries five Garmin login strategies. When any of them reach the
    MFA stage, this command pauses and waits for the 6-digit code emailed by
    Garmin. There are two ways to provide it:

    - Pass `--mfa-code 123456` upfront (single command, no waiting).
    - Run `auth login` without the flag and write the code to
      `<token_dir>/../mfa_code.txt` from another terminal — the running login
      picks it up within ~1 second and completes.
    """
    cfg = WorkerConfig()

    if mfa_code.strip():
        cfg.garmin_tokens.parent.mkdir(parents=True, exist_ok=True)
        auth_mod._mfa_code_path(cfg).write_text(mfa_code.strip(), encoding="utf-8")

    prompt = auth_mod.make_file_polling_mfa(cfg, timeout_s=float(mfa_timeout_s))

    try:
        result = auth_mod.login(cfg, prompt_mfa=prompt)
    except auth_mod.MfaRequired:
        console.print(
            "[yellow]MFA required but no callback was wired.[/yellow] "
            "This shouldn't happen — re-run `auth login` (callback is now default)."
        )
        raise typer.Exit(code=2) from None
    except auth_mod.WorkerAuthError as exc:
        console.print(f"[red]auth login failed:[/red] {exc}")
        raise typer.Exit(code=1) from None

    _print_status(result)
    console.print("[bold green]auth login: ok[/bold green]")


@auth_app.command("status")
def auth_status(
    verify: bool = typer.Option(
        False,
        "--verify/--no-verify",
        help="Hit a lightweight Garmin endpoint to confirm the token still works.",
    ),
) -> None:
    """Inspect the local token store. `--verify` adds an actual API check."""
    cfg = WorkerConfig()
    s = auth_mod.status(cfg, verify=verify)
    _print_status(s)


@auth_app.command("logout")
def auth_logout() -> None:
    """Delete the local token directory. Idempotent."""
    cfg = WorkerConfig()
    auth_mod.logout(cfg)
    console.print(f"[green]auth logout: removed[/green] {cfg.garmin_tokens}")


@sync_app.command("today")
def sync_today_cmd(
    with_details: bool = typer.Option(
        False,
        "--with-details/--no-details",
        help="Also fetch get_activity_details for each activity (capped).",
    ),
    max_details: int = typer.Option(
        10,
        "--max-details",
        min=1,
        max=50,
        help="Hard cap on per-activity detail fetches per sync run.",
    ),
) -> None:
    """Fetch the Phase 1 P0 endpoints for today and write raw snapshots + manifest."""
    cfg = WorkerConfig()
    if not cfg.has_credentials() and not cfg.garmin_tokens.exists():
        console.print(
            "[red]No Garmin credentials and no cached tokens.[/red] "
            "Run `athleteos-garmin auth login` first."
        )
        raise typer.Exit(code=2)

    try:
        result = sync_mod.sync_today(cfg, with_details=with_details, max_details=max_details)
    except auth_mod.MfaRequired:
        console.print(
            "[red]MFA required.[/red] Run `athleteos-garmin auth login` interactively first."
        )
        raise typer.Exit(code=2) from None
    except auth_mod.WorkerAuthError as exc:
        console.print(f"[red]sync failed (auth):[/red] {exc}")
        raise typer.Exit(code=1) from None

    summary = Table(title="sync today — result")
    summary.add_column("k", style="bold")
    summary.add_column("v")
    summary.add_row("Snapshot dir", str(result.snapshot_dir))
    summary.add_row("Files written", str(result.file_count))
    summary.add_row("Endpoints failed", str(result.error_count))
    console.print(summary)
    if result.error_count > 0:
        console.print(
            f"[yellow]{result.error_count} endpoint(s) failed — see manifest.errors[/yellow]"
        )
    console.print("[bold green]sync today: ok[/bold green]")


@sync_app.command("backfill")
def sync_backfill_cmd(
    days: int = typer.Option(
        90,
        "--days",
        min=1,
        max=365,
        help="Number of days back from today to sync (excluding today).",
    ),
    delay_seconds: float = typer.Option(
        1.5,
        "--delay",
        min=0.0,
        max=10.0,
        help="Sleep between consecutive days to avoid Garmin rate limits.",
    ),
    skip_existing: bool = typer.Option(
        True,
        "--skip-existing/--force",
        help="Skip dates whose snapshot dir already has a manifest.json.",
    ),
    with_details: bool = typer.Option(
        False,
        "--with-details/--no-details",
        help="Per day, also fetch get_activity()+get_activity_details() for each "
        "activity (capped). Required to populate maxHR / power / training_load / TE.",
    ),
    max_details: int = typer.Option(
        10,
        "--max-details",
        min=1,
        max=50,
        help="Hard cap on per-activity detail fetches per day.",
    ),
) -> None:
    """Backfill the Phase 1 P0 endpoints for the last N days into raw snapshots.

    Re-runs are idempotent by default: dates that already have a manifest are
    skipped (use `--force` to override). On rate-limit / network errors for a
    single day, the loop continues — re-run later to fill gaps.
    """
    import time
    from datetime import date, timedelta

    cfg = WorkerConfig()
    if not cfg.has_credentials() and not cfg.garmin_tokens.exists():
        console.print(
            "[red]No Garmin credentials and no cached tokens.[/red] "
            "Run `athleteos-garmin auth login` first."
        )
        raise typer.Exit(code=2)

    today = date.today()
    target_dates = sorted(today - timedelta(days=i) for i in range(1, days + 1))

    summary = Table(title=f"sync backfill — {days} days")
    summary.add_column("Date")
    summary.add_column("Files", justify="right")
    summary.add_column("Errors", justify="right")
    summary.add_column("Note")

    total_synced = 0
    total_skipped = 0
    total_errors = 0
    fatal_count = 0

    for i, d in enumerate(target_dates):
        day_dir = cfg.raw_dir / f"{d.year:04d}" / f"{d.month:02d}" / f"{d.day:02d}"
        manifest_path = day_dir / "manifest.json"
        if skip_existing and manifest_path.exists():
            summary.add_row(d.isoformat(), "-", "-", "skip (exists)")
            total_skipped += 1
            continue
        try:
            result = sync_mod.sync_today(
                cfg,
                today=d,
                with_details=with_details,
                max_details=max_details,
            )
            summary.add_row(
                d.isoformat(),
                str(result.file_count),
                str(result.error_count),
                "",
            )
            total_synced += 1
            total_errors += result.error_count
        except auth_mod.WorkerAuthError as exc:
            summary.add_row(d.isoformat(), "-", "auth", type(exc).__name__)
            console.print(summary)
            console.print(f"[red]sync backfill aborted (auth): {exc}[/red]")
            raise typer.Exit(code=1) from None
        except Exception as exc:  # noqa: BLE001 — partial-tolerant per existing convention
            summary.add_row(d.isoformat(), "-", "fatal", type(exc).__name__)
            fatal_count += 1
        if delay_seconds > 0 and i < len(target_dates) - 1:
            time.sleep(delay_seconds)

    console.print(summary)
    console.print(
        f"[bold green]sync backfill: {total_synced} synced, "
        f"{total_skipped} skipped, {total_errors} endpoint errors, "
        f"{fatal_count} fatal day failures[/bold green]"
    )


@upload_app.command("pending")
def upload_pending_cmd(
    only_date: str = typer.Option(
        "",
        "--date",
        help="Only upload this YYYY-MM-DD day (default: every pending day).",
    ),
) -> None:
    """Walk `~/.athleteos/garmin/raw/YYYY/MM/DD/manifest.json` and POST each pending day."""
    cfg = WorkerConfig()
    if not cfg.has_ingest():
        console.print(
            "[red]ATHLETEOS_INGEST_URL and ATHLETEOS_INGEST_KEY must be set.[/red]",
        )
        raise typer.Exit(code=2)
    assert cfg.ingest_url is not None
    assert cfg.ingest_key is not None

    pending = upload_mod.discover_pending(cfg.raw_dir)
    if only_date:
        pending = [d for d in pending if d.sync_date.isoformat() == only_date]

    if not pending:
        console.print("[green]No pending days to upload.[/green]")
        return

    table = Table(title="upload pending — result")
    table.add_column("Date")
    table.add_column("Status")
    table.add_column("Accepted")
    table.add_column("Duplicate")
    table.add_column("syncRunId")

    failures = 0
    for day in pending:
        try:
            outcome = upload_mod.upload_day(
                day=day,
                ingest_url=str(cfg.ingest_url),
                ingest_key=cfg.ingest_key,
            )
        except upload_mod.UploadError as exc:
            failures += 1
            console.print(f"[red]{day.sync_date.isoformat()}: {exc}[/red]")
            continue

        upload_mod.write_upload_result(day.day_dir, outcome)
        table.add_row(
            outcome.sync_date.isoformat(),
            outcome.status,
            str(outcome.accepted_snapshots),
            str(outcome.duplicate_snapshots),
            outcome.sync_run_id,
        )

    console.print(table)
    if failures:
        raise typer.Exit(code=1)
    console.print("[bold green]upload pending: ok[/bold green]")


fixture_app = typer.Typer(no_args_is_help=True, help="One-shot tools for committing test fixtures.")
app.add_typer(fixture_app, name="fixture")


@fixture_app.command("sanitize")
def fixture_sanitize_cmd(
    source: str = typer.Option(..., "--source", help="Source day dir (raw Garmin snapshots)."),
    target: str = typer.Option(..., "--target", help="Target dir for committed fixtures."),
) -> None:
    """Redact PII from a live raw-snapshot day and copy it into the test fixtures dir."""
    new_manifest = sanitize_mod.sanitize_day(
        source_dir=Path(source).expanduser(),
        target_dir=Path(target).expanduser(),
    )
    console.print(
        f"[green]fixture sanitize: ok[/green] — {len(new_manifest['files'])} files, "
        f"sync_date={new_manifest['sync_date']}",
    )


def main() -> None:  # pragma: no cover
    app()


if __name__ == "__main__":  # pragma: no cover
    main()
