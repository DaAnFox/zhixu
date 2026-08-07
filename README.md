# 知序

Windows 桌面端个人知识管理工具（待办 / 日志 / 知识 / 设置），基于 **Go + Gin 本地 HTTP 服务**构建，启动时以系统 Edge/Chrome 的无边框 App 模式加载前端页面，托盘常驻，单文件便携 exe 发布，数据本地存储。

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面载体 | Go 单进程 + 本地 HTTP 服务（仅监听 127.0.0.1）+ 系统托盘（systray）+ Edge/Chrome App 模式窗口 |
| 后端 | Go：`data` 包（数据访问/加密/检索）+ `server` 包（Gin REST API + 静态资源托管）+ `main`（编排） |
| 数据库 | SQLite（`modernc.org/sqlite`，纯 Go 免 CGO，WAL 模式，位于 exe 同目录 `data/zhixu.db`） |
| 加密 | AES-256-GCM 正文加密 + Argon2id 密钥派生（可选主密码 / 本地自动密钥） |
| 全文检索 | search_snapshot 快照表 + SQLite FTS5（trigram，短词 LIKE 兜底） |
| 前端框架 | Vue 3 + TypeScript + Vite |
| 状态管理 | Pinia |
| 路由 | Vue Router（Hash 模式） |
| UI 组件库 | Ant Design Vue 4（ConfigProvider 令牌统一主题，CSS 变量联动） |
| 富文本编辑器 | yuque-editor-core（Tiptap 内核 + 表格 / 代码块 / KaTeX / 任务列表） |
| 图标 | Ant Design Icons |
| HTTP 客户端 | Axios（浏览器同源请求，dev 模式代理到后端） |
| 测试 | Go 单测（data/server/browser）、Vitest、Playwright |

## 目录结构

```
GoDemo/
├── main.go                    # 程序入口：DB→加密→迁移→Gin 服务→托盘→热键→拉起浏览器
├── hotkey_windows.go          # Windows 全局热键注册（Ctrl+Shift+X 唤起界面）
├── hotkey_other.go            # 非 Windows 平台热键空实现
├── data/                      # 数据层（核心业务逻辑）
│   ├── database.go            # 连接、建表（11 张表 + FTS5）、增量迁移、默认数据
│   ├── models.go              # 唯一数据模型来源（Go 结构体 / 表结构 / 前端类型三方对齐）
│   ├── service.go             # 全部 CRUD 业务，SQL 参数化
│   ├── crypto.go              # 正文加密（AES-GCM + Argon2id 密钥分层、明文迁移）
│   └── search.go              # 全文检索（快照表 + FTS5 同步、查询）
├── server/                    # HTTP 服务层
│   ├── server.go              # Gin 路由注册、静态资源托管、SPA fallback、健康检查
│   ├── respond.go             # 统一 JSON 成功/错误响应
│   ├── handlers_*.go          # 各模块 REST handler
│   ├── docx.go                # 最小 docx 生成（Word 导出）
│   └── *_test.go              # API 层测试（httptest）
├── browser/                   # Edge/Chrome 探测与 App 模式拉起
├── tray/                      # systray 系统托盘（打开界面/备份数据库/退出）
├── cmd/                       # 命令行辅助工具
│   ├── dbcheck/               # 数据库内容巡检
│   ├── dbclean/               # 清理指定模块数据
│   └── devserver/             # 开发入口（磁盘加载前端产物）
├── data_layer_test.go         # 数据层 Go 测试
├── regression_test.go         # 回归测试
├── frontend/                  # 前端（Vue 3）
│   ├── src/
│   │   ├── views/             # 4 个页面：待办 / 日志 / 知识 / 设置
│   │   ├── stores/            # Pinia store（数据请求唯一入口）
│   │   ├── api/               # axios 客户端与后端接口封装
│   │   ├── components/        # 通用组件（FloatToolbar、UnlockScreen 等）
│   │   ├── config/            # 设计令牌、编辑器工具栏配置、设置项 schema
│   │   ├── router/            # 路由表
│   │   ├── utils/             # 快捷键管理、粘贴净化等
│   │   ├── types/             # 前端数据模型（与 data/models.go 对齐）
│   │   ├── style.css          # 设计令牌 CSS 变量 + 全局样式（读取 antd token 注入变量）
│   │   ├── App.vue            # 根组件（全局导航栏 + 解锁界面 + 路由出口）
│   │   └── main.ts            # 入口：主题变量注入、启动
│   ├── tests/                 # Playwright 集成验证脚本
│   ├── public/                # 编辑器静态资源（doc.umd.js 等）
│   ├── package.json
│   └── vite.config.ts
├── build/                     # 打包资源与产物（bin/ 已 gitignore）
├── AGENTS.md                  # 项目协作规范（身份设定 + 工程约定）
└── go.mod / go.sum
```

## 数据层

- 数据库文件：exe 同目录 `data/zhixu.db`（SQLite，WAL 模式）
- 11 张表：`projects`、`tasks`、`follow_ups`、`notebooks`、`diaries`、`diary_tags`、`knowledge_categories`、`knowledge_documents`、`backlinks`、`settings`、`search_snapshot`（另含 FTS5 虚拟表 `search_snapshot_fts`）
- 表结构变更走 `migrate()` 增量迁移；默认数据走 `seedDefaults()`
- 正文加密：启用后 `knowledge_documents.content` / `diaries.content` 以 `enc:v1:` 前缀密文存储，读取时自动解密；存量明文启动时自动迁移（迁移前文件级备份）
- 全文检索：正文保存时同步快照，≥3 字走 FTS5 trigram，短词 LIKE 兜底

## 常用命令

```bash
# 开发模式（后端服务 + 前端热更新）
go run ./cmd/devserver          # 启动后端（127.0.0.1:17321，加载 frontend/dist）
cd frontend && npm run dev      # 前端开发服务器（/api 代理到后端）

# 生产打包（单文件便携 exe，产物在 build/bin/）
cd frontend && npm run build
go build -ldflags "-H windowsgui -s -w" -o build/bin/知序.exe .

# 前端构建 / 单测
cd frontend && npm run build
cd frontend && npm test

# Go 测试
go test ./...
```

## 关键约定

- 前端不直接读写数据库 / 文件系统，一切经后端接口：`store → api(axios) → Gin handler → data`
- 后端仅监听 127.0.0.1，不对外暴露；浏览器窗口关闭后进程经托盘常驻
- 富文本内容按不可信内容处理，展示前净化，严禁裸用 `v-html`
- 设计令牌集中在 `antd-theme.ts` 与 `style.css`（CSS 变量由 antd token 注入），禁止硬编码色值
- 完整工程规范见 [AGENTS.md](AGENTS.md)
