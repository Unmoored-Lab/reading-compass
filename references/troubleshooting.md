# 故障排查

先运行：

```bash
/bin/zsh scripts/doctor.sh
```

## 网页打不开

- 检查 LaunchAgent 是否存在并处于运行状态。
- 检查端口 `43127` 是否被其他程序占用。
- 查看 `~/Library/Application Support/Reading Compass/logs/stderr.log`。
- 重新运行安装脚本不会覆盖 `data/store.json`。

## 找不到 Node.js

安装 Node.js 20 或更高版本，再重新运行安装脚本。安装脚本使用 `command -v node` 记录绝对路径，不假设 Homebrew 安装在固定位置。

## 找不到 Codex

安装脚本会依次检查：

- 环境变量 `CODEX_CLI`
- `/Applications/ChatGPT.app/Contents/Resources/codex`
- 当前 `PATH` 中的 `codex`

如果都不存在，先安装或更新 Codex desktop/CLI。

## 微信读书尚未连接

- 确认 `weread-skills` 已安装。
- 在微信读书官方 Skill 页面重新取得 API Key。
- API Key 必须以 `wrk-` 开头。
- 在书架页重新点击“连接微信读书”，让网页验证并覆盖旧钥匙串项。

## 回答中断或超时

- 页面会显示已等待时间和当前阶段。
- 可以停止回答，再编辑或重新发送原问题。
- 本机服务重启后，遗留任务会转成“可重新发送”，不会永久卡住。

