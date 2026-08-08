---
name: reading-compass
description: 安装、运行、修复或使用 Reading Compass 本地 AI 伴读网页：从微信读书搜索并添加书籍，生成无剧透初读地图与读后回顾，围绕单本书持续对话并沉淀个性化阅读路线。只要用户提到安装/导入 Reading Compass、读前地图、AI 伴读书架、把微信读书变成本地对话式阅读工具，或需要排查其本地服务、微信读书连接和 API Key 配置，就应使用本 skill。
metadata:
  compatibility: macOS, Node.js 20+, Codex desktop or Codex CLI, official weread-skills, and a WEREAD_API_KEY are required.
---

# Reading Compass

把微信读书中的书籍结构、评分、目录、阅读进度、划线与想法，转化为一个长期运行的本地 AI 伴读网页。

这个 skill 既负责安装和维护网页，也负责在依赖缺失时给用户一条清楚、安全、可以完成的路径。

## 首次使用的顺序

按以下顺序推进，不要让用户自己猜下一步：

1. 检查 `weread-skills` 是否已经安装。
2. 如果缺失，先引导安装微信读书官方 skill。
3. 检查 macOS、Node.js 和 Codex 是否满足运行条件。
4. 运行 `scripts/install-macos.sh` 安装 Reading Compass 本地服务。
5. 打开 `http://127.0.0.1:43127/library.html`。
6. 如果微信读书尚未连接，引导用户在网页的“连接微信读书”窗口中粘贴 API Key。不要要求用户把 API Key 发到聊天中。
7. 连接成功后，让用户搜索并添加第一本书。

需要完整的新手说明时，读取 [references/installation.md](references/installation.md)。遇到启动、端口、授权或生成问题时，读取 [references/troubleshooting.md](references/troubleshooting.md)。

用户要求模拟新用户、验收导出包或测试首次安装时，读取 [references/new-user-testing.md](references/new-user-testing.md)，优先使用隔离沙盒脚本，不要拿正式书架做测试。

## 检查微信读书依赖

依次检查以下位置，任一位置存在有效 `SKILL.md` 即可：

- `~/.codex/skills/weread-skills/SKILL.md`
- `~/.agents/skills/weread-skills/SKILL.md`
- `~/.codex/skills/weread/SKILL.md`
- `~/.agents/skills/weread/SKILL.md`

如果缺失，告诉用户 Reading Compass 依赖微信读书官方 skill，并提供两种安装方式：

1. 推荐：让 Codex 执行 `npx skills add gandli/weread-skills`。
2. 官方包：下载 `https://cdn.weread.qq.com/skills/weread-skills.zip` 后安装。

API Key 从微信读书官方 Skill 页面取得：

`https://weread.qq.com/r/weread-skills`

API Key 应以 `wrk-` 开头。不要读取、显示、记录或打包用户的完整 Key。

## 安装本地网页

从本 skill 目录运行：

```bash
/bin/zsh scripts/install-macos.sh
```

脚本会：

- 自动识别当前 macOS 用户、UID、Home 目录、Node 和 Codex 路径；
- 安装运行文件到 `~/Library/Application Support/Reading Compass/runtime`；
- 把用户数据单独保存在 `~/Library/Application Support/Reading Compass/data`；
- 创建仅属于当前用户的 LaunchAgent；
- 在重装和升级时保留书架、对话与讨论沉淀；
- 输出固定访问地址和诊断命令。

安装后运行 `scripts/doctor.sh`。只有健康检查、HTTP 访问和数据目录检查都通过，才告诉用户安装完成。

## 微信读书授权

优先让用户在书架页点击“连接微信读书”：

`http://127.0.0.1:43127/library.html`

网页会先用一个普通书籍搜索验证 Key，再写入 macOS 钥匙串：

- Service：`codex-weread-api-key`
- Account：当前 macOS 用户名

Key 不应写入 Skill、Git 仓库、浏览器存储、书架 JSON、日志或导出包。

如果用户坚持使用环境变量，可设置 `WEREAD_API_KEY`，但要说明 LaunchAgent 默认不会继承交互式 shell 的环境变量；网页钥匙串方式更稳妥。

## 使用网页

书架页是默认入口：

`http://127.0.0.1:43127/library.html`

用户可以：

- 搜索微信读书中的准确版本并加入书架；
- 选择“初读地图”或“读后回顾”；
- 查看结构、概念、评分、字数和预计阅读时间；
- 围绕单本书持续提问；
- 查看讨论总结、建议、关联、未决问题与个性化阅读顺序；
- 编辑重发、重新回答、停止、复制或删除历史问题。

书籍内容的回答应遵循 `weread-book-dialogue` 的证据原则；如果该 skill 可用，先读取它。书内证据不足时要承认证据边界，不能虚构原文、页码或章节细节。

## 数据与隐私

导出和升级时遵守以下边界：

- 只交付应用代码、Skill 指令、空白数据结构和文档。
- 不包含开发者的书架、划线、想法、问题、回答、讨论总结或评分偏好。
- 不包含 `WEREAD_API_KEY`、钥匙串内容、`.env`、日志或运行时数据。
- 不覆盖接收者已有的 `data/store.json`。
- 删除书籍或卸载数据属于破坏性操作，必须另行取得确认。

更完整的说明见 [references/privacy.md](references/privacy.md)。

## 完成标准

交付安装结果前确认：

- `weread-skills` 已安装或用户已得到可执行的安装步骤；
- `scripts/doctor.sh` 没有关键错误；
- `http://127.0.0.1:43127/api/health` 返回成功；
- 空书架能显示连接与添加入口；
- API Key 只保存在环境变量或 macOS 钥匙串；
- 重装前后的 `data/store.json` 保持不变。

## 新用户沙盒

在同一台 Mac 上进行回归测试时，运行：

```bash
/bin/zsh scripts/start-new-user-sandbox.sh
```

测试结束必须运行：

```bash
/bin/zsh scripts/reset-new-user-sandbox.sh
```

沙盒使用独立端口、数据目录、LaunchAgent、模拟 Home 和钥匙串条目，不会读取正式 Reading Compass 的书架或 API Key。
