# 数据与隐私边界

## 本地保存的内容

- 书架和书籍元数据
- AI 生成的初读地图与读后回顾
- 用户与 AI 的单本书对话
- 讨论总结、个性化阅读顺序与细读建议

默认数据目录：

`~/Library/Application Support/Reading Compass/data`

## 凭证

优先保存到 macOS 钥匙串：

- Service：`codex-weread-api-key`
- Account：当前 macOS 用户名

应用不应把 API Key 写入书架 JSON、浏览器存储或导出包。

## 导出包不包含

- 任何真实书架
- 任何划线、想法和阅读记录
- 任何历史问题或回答
- 任何个人画像与讨论沉淀
- API Key、Cookie、Token、`.env`、日志和钥匙串数据

## 网络边界

应用会访问微信读书 Agent API Gateway，并调用本机 Codex Agent 生成地图和回答。数据不会被 Reading Compass 额外同步到一个自建云端。

