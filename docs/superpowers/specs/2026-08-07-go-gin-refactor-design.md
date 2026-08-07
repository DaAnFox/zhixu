# 知序架构重构设计:Wails → Go+Gin + 系统浏览器 + 托盘

> 日期:2026-08-07
> 状态:已确认(决策点 D1–D9 全部按推荐方案)
> 关联文档:README.md / AGENTS.md(重构完成后同步更新)

## 1. 背景与目标

「知序」当前基于 Wails v2 + WebView2 构建,存在以下问题:

- 依赖 WebView2 运行时,打包产物无法在未安装 WebView2 的机器上直接运行;
- 前端同时维护 Tailwind CSS 4 与 Ant Design Vue 4 两套样式体系,以及 Lucide 与 AntD Icons 两套图标体系,存在视觉割裂、样式覆盖冲突、主题不统一问题;
- Wails 绑定层(wailsjs/mock)与前端调用方式耦合,文件导入导出受浏览器沙盒限制。

本次重构目标:

1. 移除 Wails 框架、WebView2 运行时依赖、Tailwind CSS 4、Lucide 图标库;
2. 后端改为 Go + Gin 本地 HTTP 服务(仅监听 127.0.0.1),go:embed 嵌入前端静态资源;
3. 新增 systray 系统托盘(跨平台),托盘常驻,支持一键唤起界面、备份数据库、完整退出;
4. 程序启动自动调用系统 Edge/Chrome 以无边框 App 模式加载前端页面;
5. 完整复用原有 data 数据层(10 张业务表、增量迁移、seed)、Go 单元测试、Windows 全局热键、yuque-editor-core 富文本编辑器;
6. 新增 crypto 模块:笔记正文 AES-GCM 字段加密 + Argon2id 密钥派生;
7. 扩展 search_snapshot 快照表配合 SQLite FTS5 完成全文检索;
8. 前端精简技术栈:仅保留 Ant Design Vue 4 + Ant Design Icons,ConfigProvider 全局主题令牌统一管控;
9. 文件导入导出、附件读写逻辑全部迁移至后端接口;
10. 编译链路废弃 wails 专属命令,改用原生 `go build` 输出轻量单 exe,脱离 WebView2,拷贝目录即可跨机器迁移;
11. 全程保留原有待办、日志、知识库全部业务功能、页面组件与工程规范。

## 2. 环境检测结论(2026-08-07 实测)

| 检测项 | 结论 |
|---|---|
| Go | 1.26.5 windows/amd64,GOROOT=D:\Code\Go(完整安装,满足 go.mod 的 go 1.25) |
| Node / npm | v22.23.1 / 10.9.8(满足 Vite 7 要求) |
| Edge | 已安装:`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` |
| Chrome | 未安装(设计需兜底:Edge 优先,Chrome 次之,最后默认浏览器) |
| FTS5 | modernc.org/sqlite 支持 FTS5;trigram 分词器支持中文,但 1–2 字查询不命中,需 LIKE 兜底 |
| Go 单元测试 | `go test ./...` 全部通过 |
| 前端测试 | vitest 15/15 通过 |
| 前端构建 | `npm run build` 成功(dist/ 产物正常) |
| 沙箱约束 | Go 构建缓存须指向系统临时目录(默认 AppData 写入被拒);下载 gin/systray 等新依赖需要网络授权 |
| 工作区 | 当前分支 `codex/knowledge-editor-stability`,存在 38 个未提交改动(用户在途工作),重构前须先提交或备份 |

## 3. 目标架构

```text
┌─────────────────────────────────────────────┐
│  Edge / Chrome (--app 无边框窗口)            │
│  Vue 3 + AntD Vue 4 前端页面                 │
│  axios → http://127.0.0.1:17321/api/*       │
└──────────────────┬──────────────────────────┘
                   │ HTTP(仅本机回环)
┌──────────────────▼──────────────────────────┐
│  Go 单进程(Gin)                              │
│  ├─ router:静态资源(go:embed) + REST API     │
│  ├─ data:SQLite(10 表,原样复用)              │
│  ├─ crypto:AES-GCM + Argon2id                │
│  ├─ search:FTS5 + search_snapshot 快照       │
│  ├─ files:导入 / Word 导出 / 备份下载         │
│  ├─ systray:托盘菜单(唤起/备份/退出)          │
│  └─ hotkey:Win32 全局热键(Ctrl+Shift+X)      │
└─────────────────────────────────────────────┘
```

调用链从 `store → wailsjs → app.go → data` 变为 `store → api(axios) → Gin handler → data`;data 层与 models 原样保留。

## 4. 后端设计

### 4.1 进程模型与启动顺序

`main.go` 按以下顺序初始化(任一步失败给出可读错误并退出):

1. 初始化数据库(`data.InitDB()`,含 migrate/seed);
2. 初始化 crypto(读取或创建密钥材料,见 §8);
3. 初始化 search(建表 + FTS5 虚拟表,触发明文→快照的补齐);
4. 端口占用检查(固定 17321):
   - 若端口已被占用且是本程序实例 → 直接拉起浏览器后退出(单实例语义);
   - 若被其他程序占用 → 输出明确错误提示;
5. 启动 Gin 服务(127.0.0.1:17321,go:embed 静态资源 + `/api` 路由);
6. 初始化 systray 托盘(常驻,不阻塞 HTTP);
7. 注册全局热键(Ctrl+Shift+X,沿用现有 `hotkey_windows.go`);
8. 拉起 Edge/Chrome App 窗口(见 §6)。

进程生命周期:浏览器窗口关闭不影响 Go 进程;托盘提供「打开界面 / 备份数据库 / 退出」。退出时注销热键、关闭数据库、退出托盘循环。

### 4.2 HTTP 服务与静态资源

- 监听地址固定 `127.0.0.1:17321`(仅回环,不对外暴露);
- `//go:embed all:frontend/dist` 嵌入前端产物;
- 静态资源走 Gin,SPA fallback:非 `/api` 且文件不存在的请求返回 `index.html`;
- API 统一前缀 `/api`,JSON 响应;错误统一格式 `{"error": {"code": "...", "message": "..."}}`;
- 所有请求参数在 handler 层做长度/类型/枚举校验(沿用安全实践);
- CORS 不必要(同源),但保留允许 127.0.0.1 同源访问即可。

### 4.3 API 路由设计(对应原约 40 个绑定方法)

| 模块 | 方法 | 路由 |
|---|---|---|
| 项目 | 列表/创建/改名/改状态/删除 | `GET|POST /api/projects`、`PATCH|DELETE /api/projects/:id` |
| 任务 | 列表/创建/更新/删除 | `GET /api/projects/:id/tasks`、`POST /api/tasks`、`PATCH|DELETE /api/tasks/:id` |
| 跟进 | 新增 | `POST /api/tasks/:id/follow-ups` |
| 笔记本 | 列表/创建/改名/改状态/删除 | `GET|POST /api/notebooks`、`PATCH|DELETE /api/notebooks/:id` |
| 日记 | 按日期查/创建/更新/删除 | `GET /api/notebooks/:id/diaries/:date`、`POST /api/diaries`、`PATCH|DELETE /api/diaries/:id` |
| 日记 | 列表/日期/标签筛选 | `GET /api/notebooks/:id/diaries`(query: `tag`)、`GET /api/notebooks/:id/diary-dates` |
| 日记标签 | 增删查 | `GET|POST /api/notebooks/:id/tags`、`DELETE /api/notebooks/:id/tags/:name` |
| 知识分类 | 列表/创建/改名/排序/删除 | `GET|POST /api/knowledge/categories`、`PATCH|DELETE /api/knowledge/categories/:id` |
| 知识文档 | 分类列表/全量/详情/创建/更新/删除 | `GET /api/knowledge/categories/:id/documents`、`GET|POST /api/knowledge/documents`、`GET|PATCH|DELETE /api/knowledge/documents/:id` |
| 反链 | 查/增 | `GET /api/knowledge/documents/:id/backlinks`、`POST /api/backlinks` |
| 设置 | 读/写 | `GET|PUT /api/settings/:key` |
| 窗口 | 唤起/热键 | `POST /api/window/open`、`POST /api/window/hotkey` |
| 加密 | 状态/解锁/启用 | `GET /api/crypto/status`、`POST /api/crypto/unlock`、`POST /api/crypto/enable` |
| 文件 | 导入/Word 导出/备份下载 | `POST /api/files/import`、`GET /api/files/export-word/:docId`、`POST /api/files/backup` |
| 检索 | 全文检索 | `GET /api/search?q=...` |

原 `FindDiary` 的「查不到返回 nil」语义保留(404 与 200+null 由 handler 统一约定:详情类接口查不到返回 `null`,前端保持兼容)。

### 4.4 单实例与端口

- 固定端口 17321,启动时 `net.Listen` 探测;
- 已占用时:尝试请求 `GET /api/system/health`,若本程序应答则直接拉起浏览器并退出;否则提示端口被其他程序占用;
- 不引入文件锁/互斥体(端口探测足够,且避免残留锁文件)。

### 4.5 生命周期与浏览器关闭

- 浏览器窗口由用户关闭,Go 服务不感知也不自动退出(托盘常驻是预期行为);
- 托盘「打开界面」在窗口已存在时忽略(不重复拉起);实现上记录最近一次拉起时间/URL,短时间重复点击不动作;
- 前端 `beforeunload` 保存逻辑保留(编辑器未保存内容提示),与后端无耦合。

## 5. 系统托盘(systray)

- 库: `github.com/getlantern/systray`(纯 Go、无 CGO、Windows/Linux/macOS 均可编译);
- 菜单项:
  1. 「打开界面」— 拉起 Edge/Chrome App 窗口;
  2. 「备份数据库」— 复制 `data/zhixu.db` 与 WAL 文件到 `data/backups/zhixu-YYYYMMDD-HHMMSS/`(含时间戳),完成后托盘气泡提示;
  3. 「退出」— 注销热键、关闭数据库、退出托盘与进程。
- 托盘图标:复用 `build/appicon.png`,转换为 Windows `.ico`(16/32/48px 多尺寸)放入 `build/`;非 Windows 平台用同一 PNG。
- Windows 上托盘图标资源在 `tray_icon_windows.go` 中以 `//go:embed` 嵌入。

## 6. 浏览器拉起(Edge/Chrome)

- 探测顺序:
  1. Edge:常见安装路径(见 §2)+ 注册表/`where msedge` 兜底;
  2. Chrome:常见安装路径 + `where chrome` 兜底;
  3. 均未找到 → 系统默认浏览器(`rundll32 url.dll,FileProtocolHandler <url>` / `cmd /c start`)。
- 启动参数:`<browser> --app=http://127.0.0.1:17321 --window-size=1280,820`(无边框 App 模式);
- 首启时启动顺序:先起服务,确认端口可访问(`GET /api/system/health` 200)再拉起浏览器,避免白屏;
- 「打开界面」幂等:URL 相同且最近 10 秒内已拉起则不重复执行。

## 7. 全局热键

- 完整复用现有 `hotkey_windows.go` / `hotkey_other.go`(纯 Win32,不依赖 Wails);
- 语义调整:原「显示/隐藏窗口」→「打开界面」(浏览器窗口无法程序化隐藏);窗口已开时忽略;
- 设置页修改热键仍走 `POST /api/window/hotkey`,复用 `keyToModsVk` 与 `SetWindowHotkey` 逻辑;
- 退出时 `unregisterWindowHotkey()`。

## 8. crypto 加密模块(新增)

### 8.1 密钥分层

采用「可选主密码 + 数据密钥(DEK)」分层:

- DEK:32 字节随机,AES-256-GCM 加密正文;
- 主密码模式:Argon2id(`time=3, memory=64MB, threads=1, keyLen=32`)+ 16 字节随机盐派生 KEK,KEK 加密 DEK 后存库;启动/解锁时输入主密码还原 DEK;
- 无主密码模式:自动生成 DEK 存于 `data/` 下本地密钥文件(0600 权限),提供「防拷走 db 直接读」级别的静态保护;
- settings 表新增键:
  - `crypto.enabled` = `"1"` / `"0"`;
  - `crypto.mode` = `"password"` / `"auto"`;
  - `crypto.kek_salt`(base64)、`crypto.kek_wrap`(base64:KEK 加密的 DEK,仅 password 模式);
  - `crypto.dek_auto`(base64,仅 auto 模式);
  - `crypto.version` = `"v1"`。
- DEK 仅驻留内存,解锁状态通过 `crypto` 包单例管理;未解锁时正文相关接口返回 403 提示「请先解锁」。

### 8.2 加密字段与存储格式

- 加密范围:`knowledge_documents.content`、`diaries.content`(正文富文本 HTML);标题、任务描述等保持明文;
- 存储格式:`enc:v1:<base64(nonce || ciphertext)>`,nonce 12 字节随机,每次保存重新生成;
- 原 `models.go` 的 `Content` 字段语义不变(对外仍是解密后的 HTML),加解密在 service 层与 handler 层之间收敛;
- 空内容不加密(空串保持 `''`)。

### 8.3 启动/解锁流程

- 未启用加密:与现状一致;
- 已启用且 mode=auto:启动时加载本地密钥文件,无需交互;
- 已启用且 mode=password:启动时 `crypto.status` 返回 `locked`,前端弹出解锁界面(主密码输入,不落盘);解锁成功后正文接口恢复正常;
- 设置页提供「启用加密」:首次启用 password 模式要求输入并二次确认主密码;已启用后可切换/重置密码(需验证旧密码)。

### 8.4 明文迁移与回滚

- 启用加密或升级时,对存量明文正文执行一次性迁移:逐条 `UPDATE` 为密文并同步快照(事务内);
- 迁移前自动文件级备份:`data/backups/migrate-<ts>/`(db+wal);
- 迁移失败:回滚事务、保留明文、返回错误与剩余条数,可重试(幂等:已带 `enc:v1:` 前缀的记录跳过);
- 迁移完成后可手动清理备份目录。

## 9. search 全文检索模块(新增)

### 9.1 search_snapshot 表

```sql
CREATE TABLE IF NOT EXISTS search_snapshot (
  doc_type   TEXT NOT NULL,             -- 'knowledge' | 'diary'
  doc_id     TEXT NOT NULL,
  title      TEXT NOT NULL DEFAULT '',
  plain_text TEXT NOT NULL DEFAULT '',  -- 去标签纯文本
  updated_at TEXT NOT NULL,
  PRIMARY KEY (doc_type, doc_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_snapshot_fts USING fts5(
  title, plain_text, tokenize='trigram'
);
```

### 9.2 中文检索策略(实测结论)

- 使用 `trigram` 分词器:3 字符及以上查询可精确命中中文子串;
- 1–2 字符查询(如「世界」「Go」)trigram 不命中 → 降级 `LIKE '%q%'` 扫描 `search_snapshot`(本地单机数据量,性能可接受);
- 查询参数需转义 FTS5 特殊字符(`"`、`*`、`-` 等);
- 结果返回 `docType / docId / title / 摘要片段`,前端跳转到对应模块并定位文档。

### 9.3 同步时机

- `UpdateKnowledgeDocument` / `UpdateDiary` 保存正文时,同一事务内同步 UPSERT 快照与 FTS 表;
- `DeleteKnowledgeDocument` / `DeleteDiary` 时同步删除;
- 标题变更也触发快照更新(仅更新 title 时);
- 迁移阶段(§8.4)补齐历史快照。

## 10. 文件导入导出与备份

浏览器沙盒限制下,前端 FileReader 仅做「选文件」,内容读写全部走后端:

| 能力 | 现状 | 重构后 |
|---|---|---|
| 导入 md/html 到编辑器 | 前端 FileReader 读文本 | `POST /api/files/import`(multipart 上传 → 后端读文本 → 返回内容) |
| 导出 Word | 依赖存在但源码未使用(docx/file-saver 为死依赖) | `GET /api/files/export-word/:docId`(后端生成 docx 下载) |
| 导出全部数据 | Settings 按钮未实现 | `POST /api/files/backup`(后端打包备份并返回下载,或落盘 data/backups 后提示) |
| 附件读写 | 无现有附件功能 | 预留 `data/attachments/` 目录与上传/下载接口,本次不实现业务 UI(见 §15 范围说明) |

前端下载统一用 axios blob + 临时 `<a download>` 触发;导出文件名服务端通过 `Content-Disposition` 下发。

## 11. 前端重构

### 11.1 依赖变更

删除:

- `tailwindcss`、`@tailwindcss/vite`;
- `lucide-vue-next`;
- `docx`、`file-saver`(已核实为死依赖,导出迁移后端后直接删除);
- `marked`(已核实源码未使用,直接删除);
- `@vue/devtools-api`(如无实际使用)。

新增:

- `axios`。

保留:ant-design-vue、@ant-design/icons-vue、pinia、vue-router、全部 @tiptap/yuque-editor-core、katex、lowlight、viewerjs、hotkeys-js、vitest、playwright、patch-package 等。

### 11.2 目录与文件变更

- 删除 `frontend/wailsjs/`、`frontend/src/mock/`;
- 新增 `frontend/src/api/`:`client.ts`(axios 实例)+ 按模块拆分的请求方法;
- `main.ts`:移除 `WindowShow` 与 mock 注入(浏览器模式下页面就绪即显示);
- `App.vue`:移除 wailsjs 与 Lucide,导航图标换 AntD Icons(见 11.6),布局类替换(见 11.4);
- `vite.config.ts`:移除 tailwindcss 插件;
- `style.css`:移除 `@import "tailwindcss"`,变量体系改为 antd CSS 变量(见 11.5)。

### 11.3 API 客户端与 store 改造

- 4 个 store(project/notes/knowledge/settings)与 App.vue 中的 wailsjs import 全部替换为 `src/api/` 方法;
- 返回结构保持与 data 包 json tag 一致(camelCase),store 内部逻辑不动;
- axios 统一错误拦截:401/403/网络错误 → 全局 message 提示(沿用现有提示风格);
- 解锁状态由 `crypto.status` 驱动,新增 `stores/crypto.ts` 或在 app store 中承载。

### 11.4 布局组件替换(Tailwind → AntD 布局)

涉及 6 个文件:App.vue、PersonalNotes.vue、ProjectManagement.vue、Settings.vue、KnowledgeBase.vue、ShortcutSetting.vue。

替换规则:

| Tailwind 类 | 替换为 |
|---|---|
| `flex` / `flex-col` / `flex-1` / `items-*` / `justify-*` / `gap-*` | `a-flex`(vertical / justify / align / gap 属性) |
| `grid grid-cols-7` 等日历栅格 | `a-row` / `a-col` 或保留少量自定义 CSS |
| `w-*` / `h-*`(布局尺寸) | 自定义语义类(`.panel`、`.tree-pane` 等,读 antd 变量) |
| `w-3 h-3` ~ `w-5 h-5`(图标尺寸) | 统一 `.icon-xs / .icon-sm / .icon-md` 或 AntD 图标 size prop |
| `p-*` / `m-*` / `rounded-*` / `border` | 自定义类或 AntD 组件属性(间距走 4/8/12/16/24/32 步进) |
| `text-sm` / `text-[13px]` 等 | 现有 `.text-body` / `.text-caption` 语义类 |
| `overflow-*` / `min-h-0` / `h-screen` | 自定义布局类(`.app-shell` 等) |

布局还原基准:全局导航栏 56px 竖栏、侧边栏 260px、知识页 260px 树 + 主编辑区 + 220px 大纲,最小窗口 820×600 回归验证。

### 11.5 主题统一(AntD cssVar)

- `antd-theme.ts` 的 ConfigProvider 开启 `cssVar: true`,antd 注入 `--ant-color-*` 全局 CSS 变量;
- `style.css` 的语义变量改为引用 antd 变量(如 `--background: var(--ant-color-bg-layout)`、`--primary: var(--ant-color-primary)`、`--muted-foreground: var(--ant-color-text-secondary)`、`--border: var(--ant-color-border)`),删除独立色值定义;
- 全部自定义样式只读 CSS 变量,禁止硬编码色值(沿用实施红线);
- 实施时核对 antd v4 实际生成的变量名并建立映射表,提交后截图回归。

### 11.6 图标替换(App.vue)

| Lucide | AntD Icons |
|---|---|
| CheckSquare | CheckSquareOutlined |
| NotebookPen | EditOutlined |
| BookOpen | BookOutlined |
| Settings | SettingOutlined |

其余页面已使用 AntD Icons,无需改动。

## 12. 构建与交付

```bash
# 前端构建(先于 go build,go:embed 依赖 dist/)
cd frontend && npm run build

# 后端打包(单文件便携 exe,脱离 WebView2)
go build -ldflags "-H windowsgui -s -w" -o build/bin/知序.exe .
```

- 产物 `build/bin/知序.exe`,首次运行在 exe 同目录创建 `data/`(db/密钥/备份);
- 目录整体拷贝即可迁移,无运行时依赖;
- `build/bin/` 保持 gitignore;
- `frontend/dist` 仍为构建产物,不手改、不提交;
- 依赖变更同步维护 `package-lock.json` 与 `go.sum`;patch-package 补丁保留在 `frontend/patches/`。

## 13. 测试与验证

### 保留

- `data_layer_test.go`、`regression_test.go`(不依赖 Wails,原样运行);
- 前端 vitest(`npm test`)。

### 新增

- crypto 测试:加解密往返、错误主密码解锁失败、auto/password 双模式、明文迁移幂等与回滚;
- search 测试:FTS5 索引同步、trigram 命中、1–2 字 LIKE 兜底、删除联动;
- API 层测试:`net/http/httptest` 覆盖主要路由与错误格式;
- Playwright:原有脚本适配新地址(127.0.0.1:17321 或 vite dev),补充托盘/解锁流程脚本(按需)。

### 验证流程(执行前需用户确认)

1. `go vet ./...`、`go test ./...`;
2. `npm test`、`npm run build`;
3. Playwright 集成验证(会短暂启动本地服务与浏览器);
4. 手动冒烟:启动 exe → Edge App 窗口出现 → 各模块 CRUD → 托盘备份 → 退出。

## 14. 删除文件清单与备份策略

删除前全部复制到 `.trash/2026-08-07/`(已 gitignore),命名带日期:

| 文件/目录 | 处理 |
|---|---|
| `wails.json` | 删除(备份) |
| `app.go` | 删除,逻辑迁移至 API handler(备份) |
| `frontend/wailsjs/` | 整目录删除(备份) |
| `frontend/src/mock/` | 整目录删除(备份) |
| `build/windows/` 下 Wails 专属文件(manifest/installer/info.json) | 删除(备份);`icon.ico` 保留复用为托盘图标 |
| `build/darwin/`(如为 Wails 资源) | 删除(备份) |
| `debug_server.py` | 评估后处理(疑似调试脚本) |
| Tailwind/Lucide 相关依赖与引用 | 随 package.json 清理 |

## 15. 风险与缓解

1. **FTS5 中文短词**:trigram 不命中 1–2 字 → LIKE 兜底(已实测验证);
2. **浏览器差异**:Edge 缺失时 Chrome、再默认浏览器逐级兜底;`--app` 参数两者一致;
3. **端口冲突**:启动探测 + health 校验 + 明确提示;
4. **加密迁移损坏**:迁移前文件级备份、事务内执行、幂等可重试;
5. **解锁体验**:password 模式重启需解锁,设计解锁页与 403 提示;auto 模式无感;
6. **工作区在途改动**:38 个未提交文件涉及重构对象,须在实施前提交或备份(见 §2);
7. **沙箱/网络**:Go 构建缓存需设 GOCACHE 到临时目录;下载 gin/systray/axios 需网络授权;
8. **附件功能**:本次无现有附件业务,仅预留目录与接口,不做 UI(超出原需求范围,标注为后续);
9. **主题变量名**:antd cssVar 实际变量名以安装版本为准,实施时核对并建立映射表。

## 16. 里程碑拆分(供 writing-plans 使用)

1. **M1 基础设施**:新增依赖、目录骨架、Gin 服务 + 静态托管 + SPA fallback + 单实例/端口;
2. **M2 API 层**:约 40 方法 REST 化,handler + 校验 + httptest;前端 axios 客户端与 4 个 store 改造;删除 wailsjs/mock;
3. **M3 前端精简**:移除 Tailwind/Lucide 依赖与样式,6 个文件布局类替换,antd cssVar 主题统一;
4. **M4 文件能力**:导入、Word 导出、数据备份后端化;
5. **M5 crypto**:密钥分层、加解密、解锁流程、明文迁移与测试;
6. **M6 search**:快照表 + FTS5 + 同步钩子 + 检索接口与测试;
7. **M7 托盘/浏览器/热键**:systray 菜单、Edge/Chrome 拉起、热键语义切换;
8. **M8 构建交付**:go build 单 exe、README/AGENTS.md 更新、Playwright 与手动冒烟验证。

各里程碑内部任务粒度控制在 2–5 分钟,实施计划单独生成。
