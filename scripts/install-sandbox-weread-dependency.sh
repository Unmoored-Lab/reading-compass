#!/bin/zsh
set -euo pipefail

SCRIPT_DIR="${0:A:h}"
SANDBOX_ROOT="${READING_COMPASS_SANDBOX_ROOT:-/tmp/reading-compass-new-user-$UID}"
SANDBOX_HOME="$SANDBOX_ROOT/home"
TARGET="$SANDBOX_HOME/.codex/skills/weread-skills"

if [[ ! -d "$SANDBOX_ROOT" ]]; then
  echo "请先运行 start-new-user-sandbox.sh。"
  exit 1
fi
if [[ -f "$TARGET/SKILL.md" ]]; then
  echo "沙盒中的 weread-skills 已经安装。"
  exit 0
fi

SOURCE=""
for candidate in "$HOME/.codex/skills/weread-skills" "$HOME/.agents/skills/weread-skills" "$HOME/.codex/skills/weread" "$HOME/.agents/skills/weread"; do
  if [[ -f "$candidate/SKILL.md" ]]; then SOURCE="$candidate"; break; fi
done

if [[ -z "$SOURCE" ]]; then
  echo "当前电脑没有可复制到沙盒的 weread-skills。"
  echo "请先按官方方式安装：npx skills add gandli/weread-skills"
  exit 1
fi

mkdir -p "$TARGET"
cp -R "$SOURCE/." "$TARGET/"
echo "已把公开的 weread-skills 文件复制到隔离 Home：$TARGET"
echo "下一步：回到沙盒网页，点击“连接微信读书”。"
echo "API Key 会写入沙盒专用钥匙串条目，不会读取正式 Reading Compass 的 Key。"

