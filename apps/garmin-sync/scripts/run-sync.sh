#!/usr/bin/env bash
# Wrapper for the launchd LaunchAgent. Runs `sync today` then `upload pending`.
# Logs to ~/.athleteos/garmin/logs/sync.log so launchd captures everything.
set -euo pipefail

REPO_DIR="${ATHLETEOS_REPO_DIR:-$(cd "$(dirname "$0")/../../.." && pwd)}"
WORKER_DIR="$REPO_DIR/apps/garmin-sync"
LOG_DIR="$HOME/.athleteos/garmin/logs"
LOG_FILE="$LOG_DIR/sync.log"

mkdir -p "$LOG_DIR"

cd "$WORKER_DIR"

{
  printf '\n=== %s ===\n' "$(date '+%Y-%m-%d %H:%M:%S %z')"
  /opt/homebrew/bin/uv run python -m athleteos_garmin_sync.cli sync today || true
  /opt/homebrew/bin/uv run python -m athleteos_garmin_sync.cli upload pending || true
} >>"$LOG_FILE" 2>&1
