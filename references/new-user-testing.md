# 新用户安装测试

## 两种测试层级

### A. 同一台 Mac 的隔离沙盒

适合日常回归测试。它隔离：

- 端口：默认 `43130`
- 应用与数据目录：`/tmp/reading-compass-new-user-<uid>`
- LaunchAgent：`com.reading-compass.new-user-sandbox`
- 微信读书钥匙串 Service 与 Account
- 用来检查依赖的模拟 Home

它仍复用系统已经安装的 Node 和 Codex，因此不能验证这两个软件的首次安装。

启动：

```bash
/bin/zsh scripts/start-new-user-sandbox.sh
```

清空并销毁：

```bash
/bin/zsh scripts/reset-new-user-sandbox.sh
```

## 分阶段验收

### 阶段 1：真正的空白状态

1. 打开脚本输出的沙盒书架地址。
2. 确认书架为 0 本。
3. 点击“添加书籍”，应自动出现微信读书依赖引导。
4. 运行 `scripts/sandbox-doctor.sh`，应明确提示沙盒中缺少 `weread-skills`，而不是误读正式 Home 中已经安装的版本。

### 阶段 2：模拟安装微信读书 skill

运行：

```bash
/bin/zsh scripts/install-sandbox-weread-dependency.sh
```

再次运行 `scripts/sandbox-doctor.sh`，`weread-skills` 检查应通过，API Key 仍应显示未配置。

### 阶段 3：首次授权

1. 从 `https://weread.qq.com/r/weread-skills` 取得 API Key。
2. 只粘贴到沙盒网页，不要发到聊天中。
3. 授权后再次运行 `sandbox-doctor.sh`，沙盒专用钥匙串检查应通过。
4. 正式环境的书架和钥匙串不应发生变化。

### 阶段 4：第一本书

1. 搜索一本书。
2. 选择准确版本和默认模式。
3. 确认生成进度可见。
4. 确认初读地图和读后回顾有明显结构差异。
5. 提问一次，检查停止、编辑重发、复制和删除。

### 阶段 5：重装保护

1. 记录沙盒 `data/store.json` 的 SHA-256。
2. 再运行一次 `start-new-user-sandbox.sh` 应拒绝覆盖现有沙盒，并提示先销毁。
3. 直接用相同环境变量运行 `install-macos.sh` 做升级。
4. 再次计算 SHA-256，书架和问答数据应保持一致。

## B. 100% 新用户环境

正式发布前，建议再用一个新的 macOS 标准账户或 macOS 虚拟机验收一次：

1. 环境中不预装 Node、Codex、微信读书 skill 或 Reading Compass。
2. 按 README 从头安装 Node 和 Codex。
3. 只把 `reading-compass.skill` 发给该环境。
4. 验证 skill 自己能解释并完成微信读书依赖安装。
5. 使用一个专门的测试微信读书账号和 API Key。
6. 走完连接、加书、生成、提问、重启和重装。

容器不适合做最终验收，因为它无法真实覆盖 macOS LaunchAgent、钥匙串和 Codex desktop 的交互。

