#!/bin/zsh
set -u

SCRIPT_DIR="${0:A:h}"
SANDBOX_ROOT="${READING_COMPASS_SANDBOX_ROOT:-/tmp/reading-compass-new-user-$UID}"

export READING_COMPASS_APP_ROOT="$SANDBOX_ROOT/app"
export READING_COMPASS_PORT="${READING_COMPASS_SANDBOX_PORT:-43130}"
export READING_COMPASS_SERVICE_LABEL="${READING_COMPASS_SANDBOX_LABEL:-com.reading-compass.new-user-sandbox}"
export READING_COMPASS_SKILL_HOME="$SANDBOX_ROOT/home"
export READING_COMPASS_KEYCHAIN_ACCOUNT="reading-compass-sandbox-$UID"
export READING_COMPASS_KEYCHAIN_SERVICE="reading-compass-new-user-sandbox"

/bin/zsh "$SCRIPT_DIR/doctor.sh"

