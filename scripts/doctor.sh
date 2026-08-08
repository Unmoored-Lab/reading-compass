#!/bin/zsh
set -u

SCRIPT_DIR="${0:A:h}"
CURRENT_UID="$(id -u)"
CURRENT_USER="$(id -un)"
SKILL_HOME="${READING_COMPASS_SKILL_HOME:-$HOME}"
KEYCHAIN_ACCOUNT="${READING_COMPASS_KEYCHAIN_ACCOUNT:-$CURRENT_USER}"
KEYCHAIN_SERVICE="${READING_COMPASS_KEYCHAIN_SERVICE:-codex-weread-api-key}"
APP_ROOT="${READING_COMPASS_APP_ROOT:-$HOME/Library/Application Support/Reading Compass}"
SERVICE_LABEL="${READING_COMPASS_SERVICE_LABEL:-com.reading-compass.local}"
APP_PORT="${READING_COMPASS_PORT:-43127}"
SERVICE_TARGET="gui/$CURRENT_UID/$SERVICE_LABEL"
FAILURES=0

pass() { echo "✓ $1"; }
fail() { echo "✗ $1"; FAILURES=$((FAILURES + 1)); }
note() { echo "→ $1"; }

[[ "$(uname -s)" == "Darwin" ]] && pass "macOS" || fail "当前不是 macOS"
command -v node >/dev/null 2>&1 && pass "Node.js $(node --version)" || fail "未找到 Node.js"

if [[ -x "/Applications/ChatGPT.app/Contents/Resources/codex" ]] || command -v codex >/dev/null 2>&1; then
  pass "Codex 可用"
else
  fail "未找到 Codex desktop/CLI"
fi

WEREAD_SKILL=""
for candidate in "$SKILL_HOME/.codex/skills/weread-skills/SKILL.md" "$SKILL_HOME/.agents/skills/weread-skills/SKILL.md" "$SKILL_HOME/.codex/skills/weread/SKILL.md" "$SKILL_HOME/.agents/skills/weread/SKILL.md"; do
  if [[ -f "$candidate" ]]; then WEREAD_SKILL="$candidate"; break; fi
done
if [[ -n "$WEREAD_SKILL" ]]; then pass "微信读书 skill：$WEREAD_SKILL"; else fail "未安装 weread-skills"; fi

if /usr/bin/security find-generic-password -a "$KEYCHAIN_ACCOUNT" -s "$KEYCHAIN_SERVICE" >/dev/null 2>&1; then
  pass "微信读书 API Key 已保存在钥匙串"
else
  note "尚未在钥匙串配置 API Key；安装后可在书架页连接"
fi

[[ -f "$APP_ROOT/runtime/server.js" ]] && pass "运行文件已安装" || fail "运行文件缺失"
[[ -d "$APP_ROOT/data" ]] && pass "数据目录已隔离" || fail "数据目录缺失"
launchctl print "$SERVICE_TARGET" >/dev/null 2>&1 && pass "LaunchAgent 正在运行" || fail "LaunchAgent 未运行"

if curl -fsS --max-time 5 "http://127.0.0.1:$APP_PORT/api/health" 2>/dev/null | grep -q '"ok":true'; then
  pass "本地网页健康检查通过"
else
  fail "无法访问 http://127.0.0.1:$APP_PORT/api/health"
fi

if (( FAILURES > 0 )); then
  echo "诊断完成：$FAILURES 个问题。"
  exit 1
fi
echo "诊断完成：关键检查均通过。"
