# 安装与首次使用

## 1. 安装微信读书官方 skill

Reading Compass 不复制微信读书接口说明，而是依赖微信读书官方 `weread-skills`。

推荐在终端运行：

```bash
npx skills add gandli/weread-skills
```

也可以让 Codex 执行：

> 请下载 https://cdn.weread.qq.com/skills/weread-skills.zip 并安装这个 skill。

公开镜像与说明：`https://github.com/gandli/weread-skills`

## 2. 获取 API Key

1. 打开 `https://weread.qq.com/r/weread-skills`。
2. 登录自己的微信读书账号。
3. 复制以 `wrk-` 开头的 API Key。

API Key 与个人微信读书身份绑定。不要把它提交到 Git、截图、聊天记录或公开文档。

## 3. 安装 Reading Compass skill

把 `reading-compass.skill` 交给 Codex，并说：

> 请安装这个 Reading Compass skill。

也可以把解压后的 `reading-compass` 文件夹放到：

```text
~/.codex/skills/reading-compass
```

重新启动 Codex，使其重新加载 skill。

## 4. 安装本地网页

告诉 Codex：

> 安装 Reading Compass 本地网页，并在完成后帮我做一次自检。

Codex 会运行 skill 中的 `scripts/install-macos.sh` 和 `scripts/doctor.sh`。

## 5. 连接微信读书

打开：

`http://127.0.0.1:43127/library.html`

点击“连接微信读书”，按页面指引粘贴 API Key。验证成功后，Key 会保存到当前 Mac 的系统钥匙串。

## 6. 添加第一本书

1. 点击“添加书籍”。
2. 搜索书名并选择准确版本。
3. 选择默认进入“初读地图”或“读后回顾”。
4. 等待本机 Agent 生成两种阅读地图。

