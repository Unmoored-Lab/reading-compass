#!/bin/zsh
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Reading Compass 当前安装器仅支持 macOS。"
  exit 1
fi

SCRIPT_DIR="${0:A:h}"
SKILL_ROOT="${SCRIPT_DIR:h}"
APP_SOURCE="$SKILL_ROOT/app"
CURRENT_UID="$(id -u)"
CURRENT_USER="$(id -un)"
KEYCHAIN_ACCOUNT="${READING_COMPASS_KEYCHAIN_ACCOUNT:-$CURRENT_USER}"
KEYCHAIN_SERVICE="${READING_COMPASS_KEYCHAIN_SERVICE:-codex-weread-api-key}"
APP_ROOT="${READING_COMPASS_APP_ROOT:-$HOME/Library/Application Support/Reading Compass}"
RUNTIME_ROOT="$APP_ROOT/runtime"
DATA_ROOT="$APP_ROOT/data"
LOG_ROOT="$APP_ROOT/logs"
LAUNCH_AGENTS_ROOT="$HOME/Library/LaunchAgents"
SERVICE_LABEL="${READING_COMPASS_SERVICE_LABEL:-com.reading-compass.local}"
APP_PORT="${READING_COMPASS_PORT:-43127}"
PLIST_TARGET="$LAUNCH_AGENTS_ROOT/$SERVICE_LABEL.plist"
SERVICE_TARGET="gui/$CURRENT_UID/$SERVICE_LABEL"
NODE_BIN="$(command -v node || true)"
CODEX_BIN="${CODEX_CLI:-}"

if [[ -z "$NODE_BIN" ]]; then
  echo "未找到 Node.js。请先安装 Node.js 20 或更高版本。"
  exit 1
fi

NODE_MAJOR="$($NODE_BIN -p 'Number(process.versions.node.split(".")[0])')"
if (( NODE_MAJOR < 20 )); then
  echo "Node.js 版本过低：$($NODE_BIN --version)。需要 20 或更高版本。"
  exit 1
fi

if [[ -z "$CODEX_BIN" && -x "/Applications/ChatGPT.app/Contents/Resources/codex" ]]; then
  CODEX_BIN="/Applications/ChatGPT.app/Contents/Resources/codex"
fi
if [[ -z "$CODEX_BIN" ]]; then
  CODEX_BIN="$(command -v codex || true)"
fi
if [[ -z "$CODEX_BIN" || ! -x "$CODEX_BIN" ]]; then
  echo "未找到 Codex。请安装 Codex desktop/CLI，或通过 CODEX_CLI 指定可执行文件。"
  exit 1
fi

if [[ ! -f "$APP_SOURCE/server.js" || ! -d "$APP_SOURCE/dist" ]]; then
  echo "Skill 包不完整：缺少 app/server.js 或 app/dist。"
  exit 1
fi

mkdir -p "$RUNTIME_ROOT/dist" "$DATA_ROOT" "$LOG_ROOT" "$LAUNCH_AGENTS_ROOT"
cp "$APP_SOURCE/server.js" "$RUNTIME_ROOT/server.js"
cp "$APP_SOURCE/dialogue-output.schema.json" "$RUNTIME_ROOT/dialogue-output.schema.json"
cp "$APP_SOURCE/book-generation-output.schema.json" "$RUNTIME_ROOT/book-generation-output.schema.json"
cp -R "$APP_SOURCE/dist/." "$RUNTIME_ROOT/dist/"

PLIST_TEMP="$(mktemp)"
trap 'rm -f "$PLIST_TEMP"' EXIT
cat > "$PLIST_TEMP" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$SERVICE_LABEL</string>
  <key>ProgramArguments</key><array><string>$NODE_BIN</string><string>$RUNTIME_ROOT/server.js</string></array>
  <key>WorkingDirectory</key><string>$RUNTIME_ROOT</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key><string>$HOME</string>
    <key>HOST</key><string>127.0.0.1</string>
    <key>PORT</key><string>$APP_PORT</string>
    <key>READING_COMPASS_DATA_PATH</key><string>$DATA_ROOT</string>
    <key>READING_COMPASS_KEYCHAIN_ACCOUNT</key><string>$KEYCHAIN_ACCOUNT</string>
    <key>READING_COMPASS_KEYCHAIN_SERVICE</key><string>$KEYCHAIN_SERVICE</string>
    <key>CODEX_CLI</key><string>$CODEX_BIN</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>$LOG_ROOT/stdout.log</string>
  <key>StandardErrorPath</key><string>$LOG_ROOT/stderr.log</string>
</dict>
</plist>
PLIST

plutil -lint "$PLIST_TEMP" >/dev/null
SERVICE_LOADED=0
CONFIG_CHANGED=1
if launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then SERVICE_LOADED=1; fi
if [[ -f "$PLIST_TARGET" ]] && cmp -s "$PLIST_TEMP" "$PLIST_TARGET"; then CONFIG_CHANGED=0; fi

if (( SERVICE_LOADED == 1 && CONFIG_CHANGED == 0 )); then
  launchctl kickstart -k "$SERVICE_TARGET"
else
  if (( SERVICE_LOADED == 1 )); then
    launchctl bootout "$SERVICE_TARGET"
    for _ in {1..20}; do
      if ! launchctl print "$SERVICE_TARGET" >/dev/null 2>&1; then break; fi
      sleep 0.1
    done
  fi
  cp "$PLIST_TEMP" "$PLIST_TARGET"
  BOOTSTRAPPED=0
  for _ in {1..5}; do
    if launchctl bootstrap "gui/$CURRENT_UID" "$PLIST_TARGET" >/dev/null 2>&1; then BOOTSTRAPPED=1; break; fi
    sleep 0.4
  done
  if (( BOOTSTRAPPED == 0 )); then
    echo "LaunchAgent 注册失败。请运行 scripts/doctor.sh 查看状态。"
    exit 1
  fi
  launchctl kickstart -k "$SERVICE_TARGET"
fi

echo "Reading Compass 已安装。"
echo "书架：http://127.0.0.1:$APP_PORT/library.html"
echo "数据：$DATA_ROOT"
echo "诊断：/bin/zsh $SCRIPT_DIR/doctor.sh"
