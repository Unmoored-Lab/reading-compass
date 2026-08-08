[English](README.md) · **简体中文**

# Reading Compass

Reading Compass 是一个长期运行在本机的微信读书 AI 伴读工具。它会把经过核验的书籍信息、目录、阅读进度、划线和个人想法，转化为无剧透初读地图、读后回顾、单本书持续对话和个性化阅读路线。

## 主要能力

- 本地书架以及书籍的搜索、新增、编辑和删除
- 不透露结局与关键转折的初读地图
- 包含概览、概念、论证结构和批判边界的读后回顾
- 每本书独立且持续积累的 AI 对话上下文
- 讨论总结、建议、关联、未决问题、阅读顺序和细读章节
- 复制、编辑重发、重新回答、停止和删除等完整对话操作
- 应用升级和电脑重启后仍然保留本地数据

## 前置要求

- macOS
- Node.js 20 或更高版本
- Codex desktop 或 Codex CLI
- 微信读书官方 skill（`weread-skills`）
- 一个以 `wrk-` 开头的微信读书 API Key

## 安装

### 1. 安装微信读书官方 skill

推荐使用：

```bash
npx skills add gandli/weread-skills
```

也可以让 Codex 下载并安装官方包：

`https://cdn.weread.qq.com/skills/weread-skills.zip`

### 2. 获取微信读书 API Key

打开[微信读书官方 Skill 页面](https://weread.qq.com/r/weread-skills)，登录自己的微信读书账号，复制以 `wrk-` 开头的 API Key。

不要把 Key 放进公开聊天、Git 提交、截图或仓库。

### 3. 安装 Reading Compass

直接从本仓库安装 Skill：

```bash
npx skills add Unmoored-Lab/reading-compass
```

然后对 Codex 说：

> 安装这个 Reading Compass skill，再安装它的本地网页，并帮我完成健康检查。

Codex 重新加载 skill 后，书架固定地址是：

`http://127.0.0.1:43127/library.html`

### 4. 连接微信读书

在书架页点击“连接微信读书”，把 API Key 粘贴到网页里。应用会先验证，再把它保存到当前 macOS 用户的系统钥匙串。

## 隐私

导出包只包含应用代码、空白数据结构和说明文档，不包含作者的书架、划线、想法、历史问答、个人画像、日志、Cookie 或 API Key。

用户数据目录：

`~/Library/Application Support/Reading Compass/data`

重新安装只更新运行文件，不会覆盖这个数据目录。

## 新用户测试沙盒

Skill 内置了一个同一台 Mac 可用的隔离测试环境：

```bash
/bin/zsh scripts/start-new-user-sandbox.sh
```

它会使用独立端口、应用目录、LaunchAgent、模拟 Home 和钥匙串条目，并且刻意从“空书架、沙盒中未安装微信读书 skill、未配置沙盒 API Key”开始。按照 `references/new-user-testing.md` 验收，结束后运行 `scripts/reset-new-user-sandbox.sh` 销毁。

正式发布前，建议再在新的 macOS 标准账户或 macOS 虚拟机中走一次完整流程。容器无法真实覆盖 LaunchAgent、钥匙串和 Codex desktop 的交互。

## 目录说明

- `SKILL.md`：触发规则与 Codex 工作流
- `scripts/`：可移植的 macOS 安装器和健康检查
- `references/`：安装、隐私、排错和新用户测试说明
- `app/`：已经清除个人数据、初始书架为空的本地网页运行文件
- `evals/`：安装与修复场景的真实测试问题

## 调用示例

> 安装 Reading Compass，带我完成微信读书依赖和 API Key 配置，再帮我添加第一本书。

## 许可证

本仓库采用 MIT License，详见 [LICENSE](LICENSE)。
