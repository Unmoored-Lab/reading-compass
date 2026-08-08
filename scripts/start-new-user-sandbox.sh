#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"
SANDBOX_ROOT="${READING_COMPASS_SANDBOX_ROOT:-/tmp/reading-compass-new-user-$UID}"
SANDBOX_HOME="$SANDBOX_ROOT/home"
SANDBOX_APP="$SANDBOX_ROOT/app"
SANDBOX_PORT="${READING_COMPASS_SANDBOX_PORT:-43130}"
SANDBOX_LABEL="${READING_COMPASS_SANDBOX_LABEL:-com.reading-compass.new-user-sandbox}"
SANDBOX_KEYCHAIN_ACCOUNT="reading-compass-sandbox-$UID"
SANDBOX_KEYCHAIN_SERVICE="reading-compass-new-user-sandbox"

if [[ -e "$SANDBOX_ROOT" ]]; then
  echo "测试环境已存在：$SANDBOX_ROOT"
  echo "若要从零开始，请先运行：/bin/zsh $SCRIPT_DIR/reset-new-user-sandbox.sh"
  exit 1
fi

mkdir -p "$SANDBOX_HOME/.codex/skills" "$SANDBOX_APP"

export READING_COMPASS_APP_ROOT="$SANDBOX_APP"
export READING_COMPASS_PORT="$SANDBOX_PORT"
export READING_COMPASS_SERVICE_LABEL="$SANDBOX_LABEL"
export READING_COMPASS_KEYCHAIN_ACCOUNT="$SANDBOX_KEYCHAIN_ACCOUNT"
export READING_COMPASS_KEYCHAIN_SERVICE="$SANDBOX_KEYCHAIN_SERVICE"

/bin/zsh "$SCRIPT_DIR/install-macos.sh"

cat <<EOF

新用户沙盒已启动：
  http://127.0.0.1:$SANDBOX_PORT/library.html

它与正式环境隔离：
  数据：$SANDBOX_APP/data
  模拟 Home：$SANDBOX_HOME
  服务：$SANDBOX_LABEL
  钥匙串：$SANDBOX_KEYCHAIN_SERVICE / $SANDBOX_KEYCHAIN_ACCOUNT

当前刻意模拟“尚未安装 weread-skills、尚未配置 API Key”。
请先打开网页体验依赖引导，再运行：
  /bin/zsh $SCRIPT_DIR/install-sandbox-weread-dependency.sh

查看分阶段验收清单：
  $SCRIPT_DIR/../references/new-user-testing.md

测试完请运行：
  /bin/zsh $SCRIPT_DIR/reset-new-user-sandbox.sh
EOF

