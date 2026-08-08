#!/bin/zsh
set -euo pipefail

SANDBOX_ROOT="${READING_COMPASS_SANDBOX_ROOT:-/tmp/reading-compass-new-user-$UID}"
SANDBOX_LABEL="${READING_COMPASS_SANDBOX_LABEL:-com.reading-compass.new-user-sandbox}"
SANDBOX_KEYCHAIN_ACCOUNT="reading-compass-sandbox-$UID"
SANDBOX_KEYCHAIN_SERVICE="reading-compass-new-user-sandbox"
SERVICE_TARGET="gui/$(id -u)/$SANDBOX_LABEL"
PLIST_TARGET="$HOME/Library/LaunchAgents/$SANDBOX_LABEL.plist"

if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then
  launchctl bootout "$SERVICE_TARGET"
fi
rm -f "$PLIST_TARGET"
/usr/bin/security delete-generic-password -a "$SANDBOX_KEYCHAIN_ACCOUNT" -s "$SANDBOX_KEYCHAIN_SERVICE" >/dev/null 2>&1 || true
rm -rf "$SANDBOX_ROOT"

echo "新用户沙盒已经销毁。正式 Reading Compass 的服务、数据和钥匙串均未改动。"

