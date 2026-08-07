# 知序

Windows 桌面端个人知识管理工具（待办 / 日志 / 知识 / 设置），基于 **Wails v2** 构建，单文件便携 exe 发布，数据本地存储。

## 技术栈

| 层 | 选型 |
|---|---|
| 桌面框架 | Wails v2（Go 1.25 + WebView2） |
| 后端 | Go：`data` 包（数据访问）+ `app.go`（Wails 绑定层） |
| 数据库 | SQLite（`modernc.org/sqlite`，纯 Go 免 CGO，WAL 模式，位于 exe 同目录 `data/zhixu.db`） |
| 前端框架 | Vue 3 + TypeScript + Vite |
| 状态管理 | Pinia |
| 路由 | Vue Router（Hash 模式） |
| UI 组件库 | Ant Design Vue 4（ConfigProvider 令牌统一主题） |
| 样式 | Tailwind CSS 4 + CSS 变量设计令牌 |
| 富文本编辑器 | yuque-editor-core（Tiptap 内核 + 表格 / 代码块 / KaTeX / 任务列表） |
| 图标 | Lucide / Ant Design Icons |
| 测试 | Go 单测（`data_layer_test.go` / `regression_test.go`）、Vitest、Playwright |

## 目录结构

```
GoDemo/
├── main.go                    # 程序入口：窗口配置、StartHidden 防黑框、生命周期
├── app.go                     # 绑定层：App 结构体，暴露给前端约 40 个方法（纯转发）
├── hotkey_windows.go          # Windows 全局热键注册（Ctrl+Shift+X 显示/隐藏窗口）
├── hotkey_other.go            # 非 Windows 平台热键空实现
├── wails.json                 # Wails 项目配置
├── data/                      # 数据层（核心业务逻辑）
│   ├── database.go            # 连接、建表（10 张表）、增量迁移、默认数据
│   ├── models.go              # 唯一数据模型来源（Go 结构体 / 表结构 / 前端类型三方对齐）
│   └── service.go             # 全部 CRUD 业务，SQL 参数化
├── cmd/                       # 命令行辅助工具
│   ├── dbcheck/               # 数据库内容巡检
│   └── dbclean/               # 清理指定模块数据
├── data_layer_test.go         # 数据层 Go 测试
├── regression_test.go         # 回归测试
├── frontend/                  # 前端（Vue 3）
│   ├── src/
│   │   ├── views/             # 4 个页面：待办 / 日志 / 知识 / 设置
│   │   ├── stores/            # Pinia store（数据请求唯一入口）
│   │   ├── components/        # 通用组件（FloatToolbar 浮层工具栏等）
│   │   ├── config/            # 设计令牌、编辑器工具栏配置、设置项 schema
│   │   ├── router/            # 路由表
│   │   ├── utils/             # 快捷键管理、粘贴净化等
│   │   ├── mock/              # 浏览器端运行 mock（wailsjs 绑定替身）
│   │   ├── style.css          # 设计令牌 CSS 变量 + 全局样式
│   │   ├── App.vue            # 根组件（全局导航栏 + 路由出口）
│   │   └── main.ts            # 入口：启动、窗口显示
│   ├── wailsjs/               # Wails 自动生成的绑定代码（勿手改）
│   ├── patches/               # patch-package 补丁（yuque-editor-core）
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
- 10 张表：`projects`、`tasks`、`follow_ups`、`notebooks`、`diaries`、`diary_tags`、`knowledge_categories`、`knowledge_documents`、`backlinks`、`settings`
- 表结构变更走 `migrate()` 增量迁移；默认数据走 `seedDefaults()`

## 常用命令

```bash
# 开发模式（前端热更新 + Go 方法可调用）
wails dev

# 生产打包（产物在 build/bin/，单文件便携 exe）
wails build

# 前端单独构建（类型检查 + vite 打包）
cd frontend && npm run build

# 前端单测
cd frontend && npm test
```

## 关键约定

- 前端不直接读写数据库 / 文件系统，一切经 Go 绑定：`store → wailsjs → app.go → data`
- 富文本内容按不可信内容处理，展示前净化，严禁裸用 `v-html`
- 设计令牌集中在 `style.css` CSS 变量与 `antd-theme.ts`，禁止硬编码色值
- 完整工程规范见 [AGENTS.md](AGENTS.md)
