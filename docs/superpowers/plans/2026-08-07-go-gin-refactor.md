# 知序 Wails → Go+Gin 重构实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将知序从 Wails v2 + WebView2 架构重构为 Go + Gin 本地 HTTP 服务 + 系统浏览器 + systray 托盘,保留全部业务功能,新增 AES-GCM/Argon2id 加密与 FTS5 全文检索,前端精简为 AntD 单一体系。

**Architecture:** 后端保留原 `data` 包(10 表/迁移/seed/测试原样),在其上新增 `data/crypto.go`(正文加密)与 `data/search.go`(快照+FTS5);新建 `server` 包提供 REST API 与 go:embed 静态托管;新建 `tray`、`browser` 包;`main.go` 负责编排(端口单实例探测 → Gin → 托盘 → 热键 → 拉起浏览器)。前端删除 wailsjs/mock/Tailwind/Lucide,store 改走 axios。

**Tech Stack:** Go 1.25+ / Gin v1.12 / getlantern/systray v1.2 / modernc.org/sqlite(FTS5 trigram)/ golang.org/x/crypto/argon2;Vue 3 / Vite 7 / Ant Design Vue 4 / axios。

**设计文档:** `docs/superpowers/specs/2026-08-07-go-gin-refactor-design.md`

**执行顺序:** 阶段 A(服务+API+前端调用链)→ B(前端精简)→ C(文件能力)→ D(crypto)→ E(search)→ F(托盘/浏览器/热键)→ G(构建交付)。每个阶段结束必须可编译、测试通过、可运行。

## 执行节奏与异常处理规则(2026-08-07 补充,必须遵守)

1. **每 2 分钟反馈:** 每个任务/子任务执行期间,最多 2 分钟必须向用户输出一次进度反馈(评论或结果摘要),禁止长时间黑盒执行。
2. **单条命令时长上限:** 除编译/全量测试外,单条命令控制在 60 秒内;超时未返回立即拆解为更小的步骤再执行。
3. **后台进程启动规范:** 禁止用 `Start-Process -RedirectStandardOutput/-RedirectStandardError` 启动常驻进程(句柄被持有会导致命令永不结束);后台服务冒烟改用"无重定向启动 + curl -m 5 探测 + Stop-Process 清理"三步,每步独立短命令。
4. **自动化优先:** 一切可写成 httptest 的验证(API、静态托管、SPA fallback)一律写成测试,减少对真实进程的依赖。
5. **死循环处理:** 同一命令/任务连续失败或长时间无响应 ≥2 次,立即停止,定位根因(如环境约束、路径语义、句柄问题),向用户说明原因后重新制定该步方案,不盲目重试。
6. **子代理通道失效时:** 若子代理无法接收任务或无产出,切换到控制器本地执行(仍按计划的任务顺序与质量标准),不反复空等。

---

## 文件结构总览

**新增(后端)**

- `server/server.go` — Gin 路由注册、静态资源托管、SPA fallback、health
- `server/respond.go` — 统一 JSON 成功/错误响应
- `server/handlers_projects.go` — 项目+任务+跟进
- `server/handlers_notebooks.go` — 笔记本+日记+标签
- `server/handlers_knowledge.go` — 分类+文档+反链
- `server/handlers_misc.go` — settings/window/crypto/search/files
- `data/crypto.go` — 密钥分层、AES-GCM、Argon2id、迁移
- `data/search.go` — search_snapshot 表、FTS5、同步、查询
- `browser/browser.go` — Edge/Chrome 探测与拉起
- `tray/tray.go` — systray 菜单(打开/备份/退出)
- `tray/tray_icon_windows.go` — Windows 托盘图标 embed

**新增(前端)**

- `frontend/src/api/client.ts` — axios 实例与错误拦截
- `frontend/src/api/projects.ts`、`tasks.ts`、`notebooks.ts`、`diaries.ts`、`knowledge.ts`、`settings.ts`、`system.ts`

**修改(后端)**

- `main.go` — 重写为编排入口
- `data/database.go` — migrate() 追加 search_snapshot 建表
- `data/service.go` — 正文加解密钩子、快照同步钩子
- `data_layer_test.go` / `regression_test.go` — 保持通过

**修改(前端)**

- `frontend/src/stores/project.ts`、`notes.ts`、`knowledge.ts`、`settings.ts` — wailsjs → api
- `frontend/src/App.vue`、`main.ts` — 移除 wailsjs/Lucide,图标与布局替换
- `frontend/src/style.css` — 移除 tailwind,变量改 antd cssVar
- `frontend/src/views/PersonalNotes.vue`、`ProjectManagement.vue`、`Settings.vue`、`KnowledgeBase.vue` — Tailwind 类替换 + 文件能力
- `frontend/src/components/ShortcutSetting.vue` — 布局类替换
- `frontend/vite.config.ts` — 移除 tailwind 插件
- `frontend/package.json` — 删 tailwind/lucide/docx/file-saver/marked,加 axios

**删除(先备份到 `.trash/2026-08-07/`)**

- `wails.json`、`app.go`、`frontend/wailsjs/`、`frontend/src/mock/`
- `build/windows/` 下 Wails 专属文件(保留 icon.ico)
- `build/darwin/`(若为 Wails 资源)、`debug_server.py`

---

# 阶段 A:HTTP 服务 + API 层 + 前端调用链

> 目标:移除 Wails 依赖后程序第一次可完整运行——Gin 提供静态页与全部 REST API,前端 4 个 store 走 axios。本阶段结束时 `go test ./...` 与 `npm test` 通过,浏览器访问 `http://127.0.0.1:17321` 全功能可用。

## A1:创建 server 包骨架(respond + health + 静态托管)

**Files:**
- Create: `server/respond.go`
- Create: `server/server.go`
- Test: `server/server_test.go`

- [ ] **Step 1:写失败测试(health 与 SPA fallback)**

```go
package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestHealth(t *testing.T) {
	r := NewRouter(nil)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/system/health", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("health status = %d, want 200", w.Code)
	}
	if !strings.Contains(w.Body.String(), "ok") {
		t.Fatalf("health body = %q, want contains ok", w.Body.String())
	}
}
```

- [ ] **Step 2:运行测试确认失败**

Run: `go test ./server/ -run TestHealth`
Expected: FAIL(cannot find package `zhixu/server`)

- [ ] **Step 3:实现 respond.go**

```go
package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// OK 返回统一成功 JSON。
func OK(c *gin.Context, data any) {
	c.JSON(http.StatusOK, gin.H{"data": data})
}

// Fail 返回统一错误 JSON {error:{code,message}}。
func Fail(c *gin.Context, status int, code, message string) {
	c.AbortWithStatusJSON(status, gin.H{
		"error": gin.H{"code": code, "message": message},
	})
}

// 由具体 handler 调用的简写。
func badRequest(c *gin.Context, msg string) { Fail(c, http.StatusBadRequest, "bad_request", msg) }
func notFound(c *gin.Context, msg string)   { Fail(c, http.StatusNotFound, "not_found", msg) }
func internal(c *gin.Context, msg string)   { Fail(c, http.StatusInternalServerError, "internal", msg) }
```

- [ ] **Step 4:实现 server.go(静态托管 + SPA fallback)**

```go
package server

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// NewRouter 构建路由。assets 为前端静态资源(由 main 通过 go:embed 注入),
// 为 nil(测试环境)时仅注册 API。
func NewRouter(assets fs.FS) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

	api := r.Group("/api")
	api.GET("/system/health", func(c *gin.Context) {
		OK(c, gin.H{"status": "ok"})
	})

	if assets != nil {
		sub, err := fs.Sub(assets, "frontend/dist")
		if err != nil {
			panic("frontend/dist not found in embedded assets: " + err.Error())
		}
		r.NoRoute(func(c *gin.Context) {
			path := c.Request.URL.Path
			if strings.HasPrefix(path, "/api/") {
				notFound(c, "接口不存在")
				return
			}
			// 静态文件存在则直接服务,否则回退 index.html(SPA)
			if _, err := fs.Stat(sub, strings.TrimPrefix(path, "/")); err == nil {
				c.FileFromFS(path, http.FS(sub))
				return
			}
			c.FileFromFS("/", http.FS(sub))
		})
		r.StaticFS("/", http.FS(sub))
	} else {
		r.NoRoute(func(c *gin.Context) {
			if strings.HasPrefix(c.Request.URL.Path, "/api/") {
				notFound(c, "接口不存在")
				return
			}
			c.String(http.StatusOK, "assets not provided (test mode)")
		})
	}
	return r
}
```

> 注:`go:embed` 不支持父目录路径,静态资源由根包 `main` 的 `//go:embed all:frontend/dist` 注入(阶段 F 接线);server 包仅接收 `fs.FS`,保持可测试性。

- [ ] **Step 5:运行测试确认通过**

Run: `go test ./server/ -run TestHealth`
Expected: PASS

- [ ] **Step 6:提交**

```bash
git add server/respond.go server/server.go server/server_test.go
git commit -m "feat: 新增 Gin 服务骨架与统一响应格式"
```

## A2:项目/任务/跟进 handler

**Files:**
- Create: `server/handlers_projects.go`
- Test: `server/handlers_projects_test.go`

- [ ] **Step 1:写失败测试(项目 CRUD 闭环)**

```go
package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"zhixu/data"
)

func newTestRouter(t *testing.T) (*gin.Engine, func()) {
	t.Helper()
	if err := data.InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
		t.Fatalf("init db: %v", err)
	}
	return NewRouter(nil), data.Close
}

func TestProjectCRUD(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	// 创建
	body, _ := json.Marshal(map[string]any{"name": "测试项目"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/projects", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("create status = %d, body=%s", w.Code, w.Body.String())
	}
	var resp struct {
		Data data.Project `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Data.Name != "测试项目" {
		t.Fatalf("name = %q", resp.Data.Name)
	}
	id := resp.Data.ID

	// 列表
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/projects", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("list status = %d", w.Code)
	}

	// 重命名
	body, _ = json.Marshal(map[string]any{"name": "改名"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/projects/"+id, bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("rename status = %d", w.Code)
	}

	// 删除
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/projects/"+id, nil))
	if w.Code != http.StatusOK {
		t.Fatalf("delete status = %d", w.Code)
	}
}
```

- [ ] **Step 2:运行测试确认失败**

Run: `go test ./server/ -run TestProjectCRUD`
Expected: FAIL(未注册路由)

- [ ] **Step 3:实现 handlers_projects.go**

```go
package server

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type projectReq struct {
	Name   string `json:"name"`
	Status string `json:"status"`
}

func registerProjectRoutes(r *gin.RouterGroup) {
	r.GET("/projects", listProjects)
	r.POST("/projects", createProject)
	r.PATCH("/projects/:id", updateProject)
	r.DELETE("/projects/:id", deleteProject)
}

func listProjects(c *gin.Context) {
	list, err := data.ListProjects()
	if err != nil {
		internal(c, "查询项目失败")
		return
	}
	OK(c, list)
}

func createProject(c *gin.Context) {
	var req projectReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "项目名称不能为空")
		return
	}
	p, err := data.CreateProject(strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建项目失败")
		return
	}
	OK(c, p)
}

func updateProject(c *gin.Context) {
	id := c.Param("id")
	var req projectReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if req.Name != "" {
		if err := data.RenameProject(id, req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.Status != "" {
		if err := data.UpdateProjectStatus(id, req.Status); err != nil {
			internal(c, "更新状态失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteProject(c *gin.Context) {
	if err := data.DeleteProject(c.Param("id")); err != nil {
		internal(c, "删除项目失败")
		return
	}
	OK(c, gin.H{"ok": true})
}
```

- [ ] **Step 4:在 server.go 的 api group 中注册路由**

在 `NewRouter` 中 `api := r.Group("/api")` 之后追加:

```go
	registerProjectRoutes(api)
```

- [ ] **Step 5:运行测试确认通过**

Run: `go test ./server/ -run TestProjectCRUD`
Expected: PASS

- [ ] **Step 6:任务与跟进 handler(同一文件追加)**

```go
type taskReq struct {
	ProjectID string                 `json:"projectId"`
	Name      string                 `json:"name"`
	Updates   map[string]interface{} `json:"updates"`
	Date      string                 `json:"date"`
	Text      string                 `json:"text"`
}

func registerTaskRoutes(r *gin.RouterGroup) {
	r.GET("/projects/:id/tasks", listTasks)
	r.POST("/tasks", createTask)
	r.PATCH("/tasks/:id", updateTask)
	r.DELETE("/tasks/:id", deleteTask)
	r.POST("/tasks/:id/follow-ups", addFollowUp)
}

func listTasks(c *gin.Context) {
	list, err := data.ListTasks(c.Param("id"))
	if err != nil {
		internal(c, "查询任务失败")
		return
	}
	OK(c, list)
}

func createTask(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "任务名称不能为空")
		return
	}
	t, err := data.CreateTask(req.ProjectID, strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建任务失败")
		return
	}
	OK(c, t)
}

func updateTask(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateTask(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新任务失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteTask(c *gin.Context) {
	if err := data.DeleteTask(c.Param("id")); err != nil {
		internal(c, "删除任务失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func addFollowUp(c *gin.Context) {
	var req taskReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Date == "" {
		badRequest(c, "跟进日期不能为空")
		return
	}
	f, err := data.AddFollowUp(c.Param("id"), req.Date, req.Text)
	if err != nil {
		internal(c, "新增跟进失败")
		return
	}
	OK(c, f)
}
```

在 `NewRouter` 中追加 `registerTaskRoutes(api)`。

- [ ] **Step 7:补充任务测试(创建→列表→更新→删除)并运行**

Run: `go test ./server/`
Expected: PASS

- [ ] **Step 8:提交**

```bash
git add server/handlers_projects.go server/server.go server/handlers_projects_test.go
git commit -m "feat: 新增项目/任务/跟进 REST API"
```

## A3:笔记本/日记/标签 handler

**Files:**
- Create: `server/handlers_notebooks.go`
- Test: `server/handlers_notebooks_test.go`

- [ ] **Step 1:写失败测试(笔记本+日记+标签闭环)**

```go
package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNotebookDiaryFlow(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	// 默认笔记本已 seed,直接取第一个
	var list struct {
		Data []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"data"`
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/notebooks", nil))
	if err := json.Unmarshal(w.Body.Bytes(), &list); err != nil || len(list.Data) == 0 {
		t.Fatalf("notebooks: %v body=%s", err, w.Body.String())
	}
	nbID := list.Data[0].ID

	// 创建日记
	body, _ := json.Marshal(map[string]any{"notebookId": nbID, "date": "2026-08-07", "title": "测试"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/diaries", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("create diary status=%d body=%s", w.Code, w.Body.String())
	}

	// 按日期查
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/notebooks/"+nbID+"/diaries/2026-08-07", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("find diary status=%d", w.Code)
	}

	// 标签增查
	body, _ = json.Marshal(map[string]any{"name": "测试标签"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/notebooks/"+nbID+"/tags", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("add tag status=%d", w.Code)
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/notebooks/"+nbID+"/tags", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("list tags status=%d", w.Code)
	}
}
```

- [ ] **Step 2:运行确认失败 → 实现 handlers_notebooks.go**

```go
package server

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type notebookReq struct {
	Name      string `json:"name"`
	Status    string `json:"status"`
	NotebookID string `json:"notebookId"`
	Date      string `json:"date"`
	Title     string `json:"title"`
	Updates   map[string]interface{} `json:"updates"`
	Tag       string `json:"name"`
}

func registerNotebookRoutes(r *gin.RouterGroup) {
	r.GET("/notebooks", listNotebooks)
	r.POST("/notebooks", createNotebook)
	r.PATCH("/notebooks/:id", updateNotebook)
	r.DELETE("/notebooks/:id", deleteNotebook)

	r.GET("/notebooks/:id/diaries", listDiaries)
	r.GET("/notebooks/:id/diaries/:date", findDiary)
	r.GET("/notebooks/:id/diary-dates", listDiaryDates)
	r.POST("/diaries", createDiary)
	r.PATCH("/diaries/:id", updateDiary)
	r.DELETE("/diaries/:id", deleteDiary)

	r.GET("/notebooks/:id/tags", listDiaryTags)
	r.POST("/notebooks/:id/tags", addDiaryTag)
	r.DELETE("/notebooks/:id/tags/:name", removeDiaryTag)
}

func listNotebooks(c *gin.Context) {
	list, err := data.ListNotebooks()
	if err != nil {
		internal(c, "查询笔记本失败")
		return
	}
	OK(c, list)
}

func createNotebook(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "笔记本名称不能为空")
		return
	}
	n, err := data.CreateNotebook(strings.TrimSpace(req.Name))
	if err != nil {
		internal(c, "创建笔记本失败")
		return
	}
	OK(c, n)
}

func updateNotebook(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if req.Name != "" {
		if err := data.RenameNotebook(c.Param("id"), req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.Status != "" {
		if err := data.UpdateNotebookStatus(c.Param("id"), req.Status); err != nil {
			internal(c, "更新状态失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteNotebook(c *gin.Context) {
	if err := data.DeleteNotebook(c.Param("id")); err != nil {
		internal(c, "删除笔记本失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listDiaries(c *gin.Context) {
	var list []*data.Diary
	var err error
	if tag := c.Query("tag"); tag != "" {
		list, err = data.ListDiariesByTag(c.Param("id"), tag)
	} else {
		list, err = data.ListDiariesByNotebook(c.Param("id"))
	}
	if err != nil {
		internal(c, "查询日记失败")
		return
	}
	OK(c, list)
}

func findDiary(c *gin.Context) {
	d, err := data.FindDiary(c.Param("id"), c.Param("date"))
	if err != nil {
		internal(c, "查询日记失败")
		return
	}
	OK(c, d) // 未找到时为 null,与旧语义一致
}

func listDiaryDates(c *gin.Context) {
	dates, err := data.ListDiaryDates(c.Param("id"))
	if err != nil {
		internal(c, "查询日期失败")
		return
	}
	OK(c, dates)
}

func createDiary(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || req.NotebookID == "" || req.Date == "" {
		badRequest(c, "笔记本与日期不能为空")
		return
	}
	d, err := data.CreateDiary(req.NotebookID, req.Date, req.Title)
	if err != nil {
		internal(c, "创建日记失败")
		return
	}
	OK(c, d)
}

func updateDiary(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Updates == nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateDiary(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新日记失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteDiary(c *gin.Context) {
	if err := data.DeleteDiary(c.Param("id")); err != nil {
		internal(c, "删除日记失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listDiaryTags(c *gin.Context) {
	tags, err := data.ListDiaryTags(c.Param("id"))
	if err != nil {
		internal(c, "查询标签失败")
		return
	}
	OK(c, tags)
}

func addDiaryTag(c *gin.Context) {
	var req notebookReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Tag == "" {
		badRequest(c, "标签名不能为空")
		return
	}
	if err := data.AddDiaryTag(c.Param("id"), req.Tag); err != nil {
		internal(c, "添加标签失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func removeDiaryTag(c *gin.Context) {
	if err := data.RemoveDiaryTag(c.Param("id"), c.Param("name")); err != nil {
		internal(c, "删除标签失败")
		return
	}
	OK(c, gin.H{"ok": true})
}
```

在 `NewRouter` 中追加 `registerNotebookRoutes(api)`。

- [ ] **Step 3:运行测试确认通过 → 提交**

Run: `go test ./server/`
Expected: PASS

```bash
git add server/handlers_notebooks.go server/handlers_notebooks_test.go server/server.go
git commit -m "feat: 新增笔记本/日记/标签 REST API"
```

## A4:知识分类/文档/反链 handler

**Files:**
- Create: `server/handlers_knowledge.go`
- Test: `server/handlers_knowledge_test.go`

- [ ] **Step 1:写失败测试(分类→子分类→文档→反链)**

```go
package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestKnowledgeFlow(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	mkCat := func(name string, parent *string) string {
		m := map[string]any{"name": name}
		if parent != nil {
			m["parentId"] = *parent
		}
		body, _ := json.Marshal(m)
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/categories", bytes.NewReader(body)))
		if w.Code != http.StatusOK {
			t.Fatalf("create cat %s: %d %s", name, w.Code, w.Body.String())
		}
		var resp struct {
			Data struct{ ID string `json:"id"` } `json:"data"`
		}
		json.Unmarshal(w.Body.Bytes(), &resp)
		return resp.Data.ID
	}

	catID := mkCat("复盘", nil)
	subID := mkCat("子分类", &catID)

	// 创建文档
	body, _ := json.Marshal(map[string]any{"categoryId": subID, "title": "周报"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/documents", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("create doc: %d %s", w.Code, w.Body.String())
	}
	var docResp struct {
		Data struct{ ID string `json:"id"` } `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &docResp)
	docID := docResp.Data.ID

	// 更新正文
	body, _ = json.Marshal(map[string]any{"updates": map[string]any{"content": "<p>正文</p>"}})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/documents/"+docID, bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("update doc: %d", w.Code)
	}

	// 详情
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/documents/"+docID, nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte("正文")) {
		t.Fatalf("get doc: %d %s", w.Code, w.Body.String())
	}

	// 反链
	body, _ = json.Marshal(map[string]any{"sourceId": docID, "targetId": docID, "context": "[[周报]]"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/backlinks", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("add backlink: %d", w.Code)
	}
}
```

- [ ] **Step 2:运行确认失败 → 实现 handlers_knowledge.go**

```go
package server

import (
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type knowledgeReq struct {
	Name      string                 `json:"name"`
	ParentID  *string                `json:"parentId"`
	SortOrder int                    `json:"sortOrder"`
	CategoryID string                `json:"categoryId"`
	Title     string                 `json:"title"`
	Updates   map[string]interface{} `json:"updates"`
	SourceID  string                 `json:"sourceId"`
	TargetID  string                 `json:"targetId"`
	Context   string                 `json:"context"`
}

func registerKnowledgeRoutes(r *gin.RouterGroup) {
	r.GET("/knowledge/categories", listKnowledgeCategories)
	r.POST("/knowledge/categories", createKnowledgeCategory)
	r.PATCH("/knowledge/categories/:id", updateKnowledgeCategory)
	r.DELETE("/knowledge/categories/:id", deleteKnowledgeCategory)

	r.GET("/knowledge/categories/:id/documents", listCategoryDocuments)
	r.GET("/knowledge/documents", listAllDocuments)
	r.GET("/knowledge/documents/:id", getKnowledgeDocument)
	r.POST("/knowledge/documents", createKnowledgeDocument)
	r.PATCH("/knowledge/documents/:id", updateKnowledgeDocument)
	r.DELETE("/knowledge/documents/:id", deleteKnowledgeDocument)

	r.GET("/knowledge/documents/:id/backlinks", listBacklinks)
	r.POST("/backlinks", addBacklink)
}

func listKnowledgeCategories(c *gin.Context) {
	list, err := data.ListKnowledgeCategories()
	if err != nil {
		internal(c, "查询分类失败")
		return
	}
	OK(c, list)
}

func createKnowledgeCategory(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "分类名称不能为空")
		return
	}
	cat, err := data.CreateKnowledgeCategory(strings.TrimSpace(req.Name), req.ParentID)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, cat)
}

func updateKnowledgeCategory(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	id := c.Param("id")
	if req.Name != "" {
		if err := data.RenameKnowledgeCategory(id, req.Name); err != nil {
			internal(c, "重命名失败")
			return
		}
	}
	if req.SortOrder != 0 {
		if err := data.UpdateCategorySortOrder(id, req.SortOrder); err != nil {
			internal(c, "更新排序失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func deleteKnowledgeCategory(c *gin.Context) {
	if err := data.DeleteKnowledgeCategory(c.Param("id")); err != nil {
		internal(c, "删除分类失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listCategoryDocuments(c *gin.Context) {
	list, err := data.ListKnowledgeDocuments(c.Param("id"))
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, list)
}

func listAllDocuments(c *gin.Context) {
	list, err := data.ListAllKnowledgeDocuments()
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, list)
}

func getKnowledgeDocument(c *gin.Context) {
	d, err := data.GetKnowledgeDocument(c.Param("id"))
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, d)
}

func createKnowledgeDocument(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.CategoryID == "" || strings.TrimSpace(req.Title) == "" {
		badRequest(c, "分类与标题不能为空")
		return
	}
	d, err := data.CreateKnowledgeDocument(req.CategoryID, strings.TrimSpace(req.Title))
	if err != nil {
		internal(c, "创建文档失败")
		return
	}
	OK(c, d)
}

func updateKnowledgeDocument(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Updates == nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.UpdateKnowledgeDocument(c.Param("id"), req.Updates); err != nil {
		internal(c, "更新文档失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func deleteKnowledgeDocument(c *gin.Context) {
	if err := data.DeleteKnowledgeDocument(c.Param("id")); err != nil {
		internal(c, "删除文档失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listBacklinks(c *gin.Context) {
	list, err := data.ListBacklinks(c.Param("id"))
	if err != nil {
		internal(c, "查询反链失败")
		return
	}
	OK(c, list)
}

func addBacklink(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.SourceID == "" || req.TargetID == "" {
		badRequest(c, "sourceId 与 targetId 不能为空")
		return
	}
	if err := data.AddBacklink(req.SourceID, req.TargetID, req.Context); err != nil {
		internal(c, "添加反链失败")
		return
	}
	OK(c, gin.H{"ok": true})
}
```

在 `NewRouter` 中追加 `registerKnowledgeRoutes(api)`。

- [ ] **Step 3:运行测试确认通过 → 提交**

Run: `go test ./server/`
Expected: PASS

```bash
git add server/handlers_knowledge.go server/handlers_knowledge_test.go server/server.go
git commit -m "feat: 新增知识分类/文档/反链 REST API"
```

## A5:settings/window handler 与路由接线

**Files:**
- Create: `server/handlers_misc.go`

- [ ] **Step 1:实现 handlers_misc.go**

```go
package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type settingReq struct {
	Value string `json:"value"`
}

type hotkeyReq struct {
	Keys []string `json:"keys"`
}

// windowActions 由 main 注入,避免 server 包反向依赖。
var windowActions = struct {
	OpenWindow    func()
	SetWindowHotkey func(keys []string) error
}{}

// SetWindowActions 供 main 注入窗口控制回调。
func SetWindowActions(open func(), setHotkey func([]string) error) {
	windowActions.OpenWindow = open
	windowActions.SetWindowHotkey = setHotkey
}

func registerMiscRoutes(r *gin.RouterGroup) {
	r.GET("/settings/:key", getSetting)
	r.PUT("/settings/:key", setSetting)
	r.POST("/window/open", openWindow)
	r.POST("/window/hotkey", setWindowHotkey)
}

func getSetting(c *gin.Context) {
	v, err := data.GetSetting(c.Param("key"))
	if err != nil {
		internal(c, "读取设置失败")
		return
	}
	OK(c, gin.H{"key": c.Param("key"), "value": v})
}

func setSetting(c *gin.Context) {
	var req settingReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.SetSetting(c.Param("key"), req.Value); err != nil {
		internal(c, "保存设置失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func openWindow(c *gin.Context) {
	if windowActions.OpenWindow != nil {
		windowActions.OpenWindow()
	}
	OK(c, gin.H{"ok": true})
}

func setWindowHotkey(c *gin.Context) {
	var req hotkeyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if windowActions.SetWindowHotkey != nil {
		if err := windowActions.SetWindowHotkey(req.Keys); err != nil {
			internal(c, "热键注册失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}
```

在 `NewRouter` 中追加 `registerMiscRoutes(api)`。

- [ ] **Step 2:编译与测试**

Run: `go test ./...`
Expected: PASS

- [ ] **Step 3:提交**

```bash
git add server/handlers_misc.go server/server.go
git commit -m "feat: 新增设置与窗口控制 REST API"
```

## A6:前端 API 客户端与 4 个 store 改造

**Files:**
- Create: `frontend/src/api/client.ts`
- Create: `frontend/src/api/projects.ts`
- Create: `frontend/src/api/notebooks.ts`
- Create: `frontend/src/api/diaries.ts`
- Create: `frontend/src/api/knowledge.ts`
- Create: `frontend/src/api/settings.ts`
- Create: `frontend/src/api/system.ts`
- Modify: `frontend/src/stores/project.ts`
- Modify: `frontend/src/stores/notes.ts`
- Modify: `frontend/src/stores/knowledge.ts`
- Modify: `frontend/src/stores/settings.ts`

- [ ] **Step 1:创建 client.ts**

```ts
import axios from 'axios'
import { message } from 'ant-design-vue'

export const http = axios.create({
  baseURL: '/api',
  timeout: 20000,
})

http.interceptors.response.use(
  (resp) => resp.data,
  (err) => {
    const msg = err.response?.data?.error?.message ?? '网络请求失败'
    message.error(msg)
    return Promise.reject(err)
  }
)

export interface ApiData<T> {
  data: T
}
```

- [ ] **Step 2:创建各模块 api 文件**

`frontend/src/api/projects.ts`:

```ts
import { http } from './client'
import type { Project, Task, FollowUp } from '../types/models'

export const listProjects = () => http.get<never, { data: Project[] }>('/projects')
export const createProject = (name: string) => http.post<never, { data: Project }>('/projects', { name })
export const renameProject = (id: string, name: string) => http.patch(`/projects/${id}`, { name })
export const updateProjectStatus = (id: string, status: string) => http.patch(`/projects/${id}`, { status })
export const deleteProject = (id: string) => http.delete(`/projects/${id}`)

export const listTasks = (projectId: string) => http.get<never, { data: Task[] }>(`/projects/${projectId}/tasks`)
export const createTask = (projectId: string, name: string) => http.post<never, { data: Task }>('/tasks', { projectId, name })
export const updateTask = (id: string, updates: Record<string, unknown>) => http.patch(`/tasks/${id}`, { updates })
export const deleteTask = (id: string) => http.delete(`/tasks/${id}`)
export const addFollowUp = (taskId: string, date: string, text: string) =>
  http.post<never, { data: FollowUp }>(`/tasks/${taskId}/follow-ups`, { date, text })
```

`frontend/src/api/notebooks.ts`:

```ts
import { http } from './client'
import type { Notebook } from '../types/models'

export const listNotebooks = () => http.get<never, { data: Notebook[] }>('/notebooks')
export const createNotebook = (name: string) => http.post<never, { data: Notebook }>('/notebooks', { name })
export const renameNotebook = (id: string, name: string) => http.patch(`/notebooks/${id}`, { name })
export const updateNotebookStatus = (id: string, status: string) => http.patch(`/notebooks/${id}`, { status })
export const deleteNotebook = (id: string) => http.delete(`/notebooks/${id}`)
```

`frontend/src/api/diaries.ts`:

```ts
import { http } from './client'
import type { Diary } from '../types/models'

export const listDiaries = (notebookId: string, tag?: string) =>
  http.get<never, { data: Diary[] }>(`/notebooks/${notebookId}/diaries`, { params: tag ? { tag } : {} })
export const findDiary = (notebookId: string, date: string) =>
  http.get<never, { data: Diary | null }>(`/notebooks/${notebookId}/diaries/${date}`)
export const listDiaryDates = (notebookId: string) =>
  http.get<never, { data: string[] }>(`/notebooks/${notebookId}/diary-dates`)
export const createDiary = (notebookId: string, date: string, title: string) =>
  http.post<never, { data: Diary }>('/diaries', { notebookId, date, title })
export const updateDiary = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/diaries/${id}`, { updates })
export const deleteDiary = (id: string) => http.delete(`/diaries/${id}`)
export const listDiaryTags = (notebookId: string) =>
  http.get<never, { data: string[] }>(`/notebooks/${notebookId}/tags`)
export const addDiaryTag = (notebookId: string, name: string) =>
  http.post(`/notebooks/${notebookId}/tags`, { name })
export const removeDiaryTag = (notebookId: string, name: string) =>
  http.delete(`/notebooks/${notebookId}/tags/${encodeURIComponent(name)}`)
```

`frontend/src/api/knowledge.ts`:

```ts
import { http } from './client'
import type { KnowledgeCategory, KnowledgeDocument, Backlink } from '../types/models'

export const listKnowledgeCategories = () => http.get<never, { data: KnowledgeCategory[] }>('/knowledge/categories')
export const createKnowledgeCategory = (name: string, parentId: string | null) =>
  http.post<never, { data: KnowledgeCategory }>('/knowledge/categories', { name, parentId })
export const renameKnowledgeCategory = (id: string, name: string) =>
  http.patch(`/knowledge/categories/${id}`, { name })
export const updateCategorySortOrder = (id: string, sortOrder: number) =>
  http.patch(`/knowledge/categories/${id}`, { sortOrder })
export const deleteKnowledgeCategory = (id: string) => http.delete(`/knowledge/categories/${id}`)

export const listCategoryDocuments = (categoryId: string) =>
  http.get<never, { data: KnowledgeDocument[] }>(`/knowledge/categories/${categoryId}/documents`)
export const listAllKnowledgeDocuments = () =>
  http.get<never, { data: KnowledgeDocument[] }>('/knowledge/documents')
export const getKnowledgeDocument = (id: string) =>
  http.get<never, { data: KnowledgeDocument }>(`/knowledge/documents/${id}`)
export const createKnowledgeDocument = (categoryId: string, title: string) =>
  http.post<never, { data: KnowledgeDocument }>('/knowledge/documents', { categoryId, title })
export const updateKnowledgeDocument = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/knowledge/documents/${id}`, { updates })
export const deleteKnowledgeDocument = (id: string) => http.delete(`/knowledge/documents/${id}`)

export const listBacklinks = (targetDocId: string) =>
  http.get<never, { data: Backlink[] }>(`/knowledge/documents/${targetDocId}/backlinks`)
export const addBacklink = (sourceId: string, targetId: string, context: string) =>
  http.post('/backlinks', { sourceId, targetId, context })
```

`frontend/src/api/settings.ts`:

```ts
import { http } from './client'

export const getSetting = (key: string) => http.get<never, { data: { key: string; value: string } }>(`/settings/${key}`)
export const setSetting = (key: string, value: string) => http.put(`/settings/${key}`, { value })
```

`frontend/src/api/system.ts`:

```ts
import { http } from './client'

export const openWindow = () => http.post('/window/open')
export const setWindowHotkey = (keys: string[]) => http.post('/window/hotkey', { keys })
```

- [ ] **Step 3:前端类型收敛(`frontend/src/types/models.ts`)**

> 原 store 从 `wailsjs/go/models` import 类型。删除 wailsjs 后,新增本地类型文件(内容与 `data/models.go` 的 json tag 对齐):

```ts
export interface Project {
  id: string
  name: string
  status: 'active' | 'achieved' | 'closed'
  createdAt: string
  sortOrder: number
}

export interface FollowUp {
  id: string
  date: string
  text: string
}

export interface Task {
  id: string
  projectId: string
  name: string
  priority: 'high' | 'medium' | 'low'
  status: 'todo' | 'in_progress' | 'done' | 'paused' | 'abandoned'
  dueDate: string | null
  description: string
  assignee: string | null
  followUps: FollowUp[]
  createdAt: string
  updatedAt: string
}

export interface Notebook {
  id: string
  name: string
  status: 'open' | 'closed'
  createdAt: string
  sortOrder: number
}

export interface Diary {
  id: string
  notebookId: string
  date: string
  title: string
  weather: string | null
  mood: string | null
  content: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

export interface KnowledgeCategory {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
}

export interface KnowledgeDocument {
  id: string
  categoryId: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export interface Backlink {
  sourceDocId: string
  targetDocId: string
  context: string
  sourceTitle: string
}
```

- [ ] **Step 4:改造 4 个 store(替换 wailsjs import)**

`frontend/src/stores/project.ts` 顶部 import 改为:

```ts
import * as api from '../api/projects'
import type { Project, Task, FollowUp } from '../types/models'
```

`frontend/src/stores/notes.ts` 顶部 import 改为:

```ts
import * as nbApi from '../api/notebooks'
import * as diaryApi from '../api/diaries'
import type { Notebook, Diary } from '../types/models'
```

`frontend/src/stores/knowledge.ts` 顶部 import 改为:

```ts
import * as api from '../api/knowledge'
import type { KnowledgeCategory, KnowledgeDocument, Backlink } from '../types/models'
```

`frontend/src/stores/settings.ts` 顶部 import 改为:

```ts
import * as api from '../api/settings'
```

> 每个 store 内部调用 `await api.xxx(...)` 时注意:axios 拦截器已解包 `resp.data`,因此原 `CreateProject(name)` 的 Promise<Project> 语义由 `api.createProject(name)` 返回 `{data: Project}`——store 内需取 `.data`(或统一在 api 函数里 `then(r => r.data)` 收敛)。**统一采用:api 函数内直接返回 `r.data`**,即:

```ts
export const listProjects = () => http.get<never, { data: Project[] }>('/projects').then(r => r.data)
```

逐个文件按此模式替换后,删除 store 中对 `wailsjs/go/main/App` 与 `wailsjs/go/models` 的 import。

- [ ] **Step 5:运行前端测试与类型检查**

Run: `npm test` 与 `npx vue-tsc --noEmit`
Expected: 无报错(store 测试用例适配新 import 路径)

- [ ] **Step 6:提交**

```bash
git add frontend/src/api frontend/src/stores frontend/src/types
git commit -m "refactor: 前端数据层从 wailsjs 切换为 axios REST API"
```

## A7:App.vue / main.ts 去 wailsjs,删除 wailsjs 与 mock

**Files:**
- Modify: `frontend/src/App.vue`
- Modify: `frontend/src/main.ts`
- Delete: `frontend/wailsjs/`
- Delete: `frontend/src/mock/`

- [ ] **Step 1:main.ts 移除 WindowShow 与 mock 注入**

```ts
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import Antd from 'ant-design-vue'
import App from './App.vue'
import router from './router'
import './style.css'
import 'ant-design-vue/dist/reset.css'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(Antd)
app.mount('#app')
```

- [ ] **Step 2:App.vue 移除 wailsjs 与 Lucide,接入 API**

`<script>` 中删除:

```ts
import { CheckSquare, NotebookPen, BookOpen, Settings } from 'lucide-vue-next'
import { ToggleWindow, SetWindowHotkey } from '../wailsjs/go/main/App'
```

改为:

```ts
import { CheckSquareOutlined, EditOutlined, BookOutlined, SettingOutlined } from '@ant-design/icons-vue'
import * as systemApi from './api/system'
```

`navItems` 的 icon 依次替换为 `CheckSquareOutlined` / `EditOutlined` / `BookOutlined` / `SettingOutlined`;模板中 `Settings` 组件引用同步替换为 `SettingOutlined`;`toggleWindow` 与 `SetWindowHotkey` 调用改为 `systemApi.openWindow()` 与 `systemApi.setWindowHotkey(...)`(均为异步,原 try/catch 保留)。

`template` 中 Lucide 图标尺寸由 CSS `.nav-item svg {width/height:20px}` 控制,AntD Icons 同样渲染 svg,无需改样式。

- [ ] **Step 3:备份并删除 wailsjs 与 mock**

```powershell
New-Item -ItemType Directory -Force '.trash/2026-08-07' | Out-Null
Copy-Item -Recurse 'frontend/wailsjs' '.trash/2026-08-07/wailsjs'
Copy-Item -Recurse 'frontend/src/mock' '.trash/2026-08-07/mock'
Remove-Item -Recurse -Force 'frontend/wailsjs'
Remove-Item -Recurse -Force 'frontend/src/mock'
```

同时删除 `frontend/src/stores/__tests__/knowledge-reload.test.ts` 中对 mock 的引用(如引用),改为对真实 store 逻辑的测试(仅保留不依赖后端的行为测试)。

- [ ] **Step 4:全量验证**

Run: `npm test`、`npx vue-tsc --noEmit`、`npm run build`
Expected: 全部通过;`frontend/dist` 更新

Run: `go test ./...`
Expected: PASS

- [ ] **Step 5:创建开发入口并本地冒烟(用户已授权直接验证)**

新建 `cmd/devserver/main.go`(开发用临时入口,阶段 F 后由 main 取代):

```go
package main

import (
	"log"
	"net/http"
	"os"

	"zhixu/data"
	"zhixu/server"
)

func main() {
	if err := data.InitDB(); err != nil {
		log.Fatal("db init:", err)
	}
	defer data.Close()
	// 开发入口:直接从磁盘读取前端产物(go:embed 由正式 main 负责)
	r := server.NewRouter(os.DirFS("frontend/dist"))
	log.Println("dev server: http://127.0.0.1:17321")
	if err := http.ListenAndServe("127.0.0.1:17321", r); err != nil {
		log.Fatal("listen:", err)
	}
}
```

> 注:`go:embed` 只能引用包目录内文件,开发入口改用 `os.DirFS` 从磁盘加载 `frontend/dist`(需在项目根运行);正式打包时由根包 `main` 的 embed 注入(阶段 F)。

启动并验证(分三步,每步独立短命令;禁用人重定向):

```powershell
# 1) 编译(独立命令)
go build -o $env:TEMP\devserver.exe ./cmd/devserver

# 2) 启动(无 -RedirectStandardOutput,避免句柄挂起)
$p = Start-Process -FilePath $env:TEMP\devserver.exe -WorkingDirectory 'D:\Code\MyTest\GoDemo' -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 3

# 3) 探测(curl 强制 5 秒超时)
curl.exe -s -m 5 -o NUL -w "health:%{http_code}\n" http://127.0.0.1:17321/api/system/health
curl.exe -s -m 5 -o NUL -w "projects:%{http_code}\n" http://127.0.0.1:17321/api/projects
curl.exe -s -m 5 -o NUL -w "index:%{http_code}\n" http://127.0.0.1:17321/

# 4) 清理
Stop-Process -Id $p.Id -Force
```

确认三个端点返回 200(此时尚无托盘/浏览器自动拉起,属预期)。冒烟通过后提交:

- [ ] **Step 6:提交**

```bash
git add frontend/src/App.vue frontend/src/main.ts frontend/src/stores
git commit -m "refactor: 移除 wailsjs 与 mock,前端调用切换完成"
```

> **阶段 A 完成判定:** `go test ./...`、`npm test`、`npm run build` 全通过;手动访问 17321 全功能可用;`wailsjs/` 与 `mock/` 已删除并备份。

---

# 阶段 B:前端精简(Tailwind/Lucide 移除 + antd cssVar 主题)

> 目标:前端仅保留 AntD 体系;Tailwind 类替换为 a-flex/a-space/a-row 与自定义语义类;样式只读 antd CSS 变量。每个文件替换后立即 `npm run build` 验证。

## B1:移除 Tailwind/Lucide 依赖与 vite 插件

**Files:**
- Modify: `frontend/package.json`
- Modify: `frontend/vite.config.ts`
- Modify: `frontend/src/style.css`
- Modify: `frontend/src/config/antd-theme.ts`

- [ ] **Step 1:package.json 移除依赖**

```powershell
cd frontend
npm uninstall tailwindcss @tailwindcss/vite lucide-vue-next docx file-saver marked @types/file-saver @vue/devtools-api
```

> 执行前确认 `marked`、`docx`、`file-saver`、`@vue/devtools-api` 无引用(阶段 A 已核实为死依赖)。

- [ ] **Step 2:vite.config.ts 移除 tailwind 插件**

```ts
import {defineConfig} from 'vite'
import vue from '@vitejs/plugin-vue'
import {yuqueAssets} from 'yuque-editor-core/vite-assets'
import {resolve} from 'path'

export default defineConfig({
  plugins: [vue(), yuqueAssets()],
  resolve: {
    alias: {
      '@editor-core': resolve(__dirname, 'src/editor-core'),
    },
  },
  server: {
    port: 17321,
    host: '127.0.0.1',
    proxy: {
      '/api': 'http://127.0.0.1:17321',
    },
  },
})
```

> dev server 端口改 17321 便于与后端一致;`/api` 代理在 `go run .` 与 `npm run dev` 并存时生效(生产环境同源,无需代理)。

- [ ] **Step 3:style.css 移除 tailwind 入口并新增语义工具类**

删除首行 `@import "tailwindcss";`。在文件末尾追加(替换 Tailwind 常用工具类的自定义实现,无色值硬编码):

```css
/* ── 布局与尺寸工具类(替代 Tailwind,读 antd 变量) ── */
.h-screen { height: 100vh; }
.h-full { height: 100%; }
.min-h-0 { min-height: 0; }
.flex-1 { flex: 1 1 0%; }
.overflow-hidden { overflow: hidden; }
.overflow-y-auto { overflow-y: auto; }
.flex { display: flex; }
.flex-col { flex-direction: column; }
.items-center { align-items: center; }
.justify-between { justify-content: space-between; }
.justify-items-center { justify-items: center; }
.gap-0 { gap: 0; }
.gap-3 { gap: 12px; }
.text-center { text-align: center; }
.transition-colors { transition: background 140ms ease, color 140ms ease; }

/* 图标尺寸(替代 w-* h-*) */
.icon-xs { width: 12px; height: 12px; }
.icon-sm { width: 14px; height: 14px; }
.icon-md { width: 16px; height: 16px; }
.icon-lg { width: 20px; height: 20px; }
```

> 说明:各视图内的 `w-[240px]`、`border-r`、`p-4`、`rounded-[var(--radius-sm)]`、`text-[13px]` 等属于"每个页面独立的结构样式",优先收进该页 `<style scoped>` 的语义类(如 `.tree-pane { width: 240px; border-right: 1px solid var(--ant-color-border); padding: 16px; }`),不放进全局工具类,避免全局污染。

- [ ] **Step 4:antd-theme.ts 开启 cssVar**

```ts
export const themeConfig = {
  cssVar: true,
  token: {
    // 现有 token 保持不变
  },
  components: {
    // 现有组件 token 保持不变
  },
}
```

- [ ] **Step 5:style.css 变量改为 antd 变量引用**

映射表(实施时用浏览器 devtools 核对 antd v4 实际变量名,不一致以实际为准并回填此表):

| 原变量 | 改为 |
|---|---|
| `--background` | `var(--ant-color-bg-layout)` |
| `--foreground` / `--ink` | `var(--ant-color-text)` |
| `--card` / `--surface` | `var(--ant-color-bg-container)` |
| `--muted` / `--surface-2` | `var(--ant-color-bg-spotlight)` |
| `--muted-foreground` / `--ink-2` | `var(--ant-color-text-secondary)` |
| `--ink-3` | `var(--ant-color-text-tertiary)` |
| `--border` / `--line` / `--input` | `var(--ant-color-border)` |
| `--primary` / `--brand` / `--ring` | `var(--ant-color-primary)` |
| `--primary-foreground` / `--brand-ink` | `var(--ant-color-white)` |
| `--state-success` | `var(--ant-color-success)` |
| `--state-warning` | `var(--ant-color-warning)` |
| `--state-error` | `var(--ant-color-error)` |
| `--state-info` | `var(--ant-color-info)` |
| `--radius-sm/md/lg` | 保留原值(与 antd borderRadiusSM/MD/LG 一致) |
| `--shadow-1/2/3` | 保留原值 |
| `--font-sans/mono` | 保留原值 |

`--color-primary-*`、`--color-neutral-*` 系列色阶:保留(编辑器与图表仍用),不删除。

- [ ] **Step 6:构建验证**

Run: `npm run build`
Expected: 成功;打开 dev server 检查无样式丢失(核对导航栏、卡片、弹窗边框色)。

- [ ] **Step 7:提交**

```bash
git add frontend/package.json frontend/package-lock.json frontend/vite.config.ts frontend/src/style.css frontend/src/config/antd-theme.ts
git commit -m "refactor: 移除 Tailwind/Lucide 依赖,主题切换为 antd cssVar"
```

## B2:App.vue 布局与图标收尾

**Files:**
- Modify: `frontend/src/App.vue`

- [ ] **Step 1:模板布局替换**

`<div class="h-screen overflow-hidden">` 保持(已有自定义类);内层 `<div class="flex flex-col transition-all duration-200 ease-out h-screen">` 改为:

```html
<a-flex vertical class="h-screen" :style="{ marginLeft: '56px', transition: 'all 140ms ease' }">
  <main class="flex-1 overflow-y-auto" style="background: var(--background);">
    <router-view />
  </main>
</a-flex>
```

`<main class="flex-1 min-h-0 flex flex-col overflow-y-auto">` 的语义已并入上述 a-flex 结构;`body, #app` 基础样式保留。

- [ ] **Step 2:图标替换核对**

确认 `navItems` 使用 `CheckSquareOutlined / EditOutlined / BookOutlined / SettingOutlined`,模板无 `lucide` 残留;`<component :is="item.icon" />` 渲染 AntD 图标时给图标加 `class="icon-lg"`:

```html
<component :is="item.icon" class="icon-lg" />
```

`Settings` 直接引用处同步改为 `<SettingOutlined class="icon-lg" />`。

- [ ] **Step 3:搜索残留并验证**

Run: `rg -n "lucide|w-[0-9]|h-[0-9]|flex flex-col" frontend/src/App.vue`
Expected: 无 Tailwind/Lucide 残留

Run: `npm run build`
Expected: 成功

- [ ] **Step 4:提交**

```bash
git add frontend/src/App.vue
git commit -m "refactor: 全局导航布局改用 AntD 布局组件与 AntD 图标"
```

## B3:PersonalNotes.vue 布局替换

**Files:**
- Modify: `frontend/src/views/PersonalNotes.vue`

- [ ] **Step 1:替换清单(按出现位置逐一替换)**

| 原类 | 替换 |
|---|---|
| `flex flex-col h-full flex-1 overflow-hidden min-h-0` | `a-flex vertical class="h-full"` + 内部 `overflow-hidden` |
| `flex w-[240px] border-r p-4` | `a-flex class="tree-pane"` + scoped CSS `.tree-pane { width:240px; border-right:1px solid var(--ant-color-border); padding:16px; }` |
| `flex flex-col gap-3 overflow-y-auto` | `a-flex vertical gap-3`(gap=12) |
| `w-3.5 h-3.5` / `w-3 h-3` / `w-4 h-4` / `w-5 h-5` | `.icon-xs/.icon-sm/.icon-md/.icon-lg` |
| `flex items-center justify-between p-1 rounded-[var(--radius-sm)] transition-colors text-[13px]` | `a-flex justify="space-between" align="center" class="date-chip"` + scoped CSS(13px/圆角/背景透明) |
| `grid grid-cols-7 gap-0 text-center text-[10px]` | 保留 `grid grid-cols-7`(自定义 class)+ scoped CSS;`.calendar-grid { display:grid; grid-template-columns:repeat(7,1fr); gap:0; text-align:center; font-size:10px; }` |
| `grid grid-cols-7 gap-0 justify-items-center` | 同上 + `justify-items:center` |
| `flex-1 flex flex-col overflow-hidden` | `a-flex vertical flex-1 overflow-hidden` |
| `flex-1 overflow-hidden h-full` | `a-flex flex-1 class="h-full"` |
| `flex gap-3` 等 | `a-flex gap-3` |
| `text-body` / `text-caption` / `text-h3` | 保留(已是自定义语义类) |

- [ ] **Step 2:验证**

Run: `rg -n "w-\[|w-[0-9]|h-[0-9]|lucide" frontend/src/views/PersonalNotes.vue`
Expected: 仅剩自定义类

Run: `npm run build`
Expected: 成功

- [ ] **Step 3:提交**

```bash
git add frontend/src/views/PersonalNotes.vue
git commit -m "refactor: 日志页布局类替换为 AntD 布局组件"
```

## B4:ProjectManagement.vue 布局替换

**Files:**
- Modify: `frontend/src/views/ProjectManagement.vue`

- [ ] **Step 1:替换清单**

该文件 Tailwind 类以 `flex h-full min-h-0`、`w-4 h-4`(任务图标)、`overflow-y-auto`、`w-10 h-10`(项目图标)、`flex flex-1`、`text-caption/text-body` 为主:

| 原类 | 替换 |
|---|---|
| `flex h-full min-h-0` | `a-flex class="h-full"` + `min-h-0` 保留自定义类 |
| `w-4 h-4`(任务行图标) | `.icon-md` |
| `w-3.5 h-3.5`(次级图标) | `.icon-sm` |
| `w-10 h-10`(项目头像块) | scoped `.project-avatar { width:40px; height:40px; }` |
| `overflow-y-auto` | 保留自定义类 |
| `flex flex-1` | `a-flex flex-1` |
| `flex items-center justify-between` | `a-flex justify="space-between" align="center"` |
| `p-1 rounded-[var(--radius-sm)] transition-colors` | scoped `.row-action` 类 |
| `w-5 h-5 text-body text-caption` | `.icon-lg` + 语义文本类 |
| `w-[240px] border-r p-4` | scoped `.tree-pane`(与 B3 同名规则一致) |

- [ ] **Step 2:验证并提交**

Run: `rg -n "w-\[|w-[0-9]|h-[0-9]|lucide" frontend/src/views/ProjectManagement.vue`(仅剩自定义类)→ `npm run build` → commit

```bash
git add frontend/src/views/ProjectManagement.vue
git commit -m "refactor: 项目页布局类替换为 AntD 布局组件"
```

## B5:Settings.vue 布局替换

**Files:**
- Modify: `frontend/src/views/Settings.vue`

- [ ] **Step 1:替换清单**

该文件 Tailwind 类:`w-3.5 h-3.5`(图标)、`flex gap-3`、`text-caption`、`text-sm`、`text-h3`:

| 原类 | 替换 |
|---|---|
| `w-3.5 h-3.5` | `.icon-sm` |
| `flex gap-3` | `a-flex gap-3` |
| `text-sm` | `text-body` |
| `flex items-center justify-between` | `a-flex justify="space-between" align="center"` |
| `text-h3` / `text-caption` | 保留 |

- [ ] **Step 2:验证并提交**

Run: `rg -n "w-\[|w-[0-9]|h-[0-9]|lucide|text-sm" frontend/src/views/Settings.vue` → `npm run build` → commit

```bash
git add frontend/src/views/Settings.vue
git commit -m "refactor: 设置页布局类替换为 AntD 布局组件"
```

## B6:KnowledgeBase.vue 布局替换

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue`

- [ ] **Step 1:替换清单**

该文件 Tailwind 类:`w-5 h-5 text-body text-caption`(树节点图标/标签)、`text-sm text-gray-500`(空态):

| 原类 | 替换 |
|---|---|
| `w-5 h-5` | `.icon-lg` |
| `text-sm text-gray-500` | `.text-caption`(灰阶即 text-tertiary) |
| `text-body` / `text-caption` | 保留 |

> 知识页布局(260px 树 + 编辑区 + 220px 大纲)本身是固定 CSS 结构,不受 Tailwind 移除影响;仅清理上述内联工具类。

- [ ] **Step 2:验证并提交**

Run: `rg -n "w-\[|w-[0-9]|h-[0-9]|lucide|text-gray" frontend/src/views/KnowledgeBase.vue` → `npm run build` → commit

```bash
git add frontend/src/views/KnowledgeBase.vue
git commit -m "refactor: 知识页清理 Tailwind 工具类"
```

## B7:ShortcutSetting.vue 布局替换

**Files:**
- Modify: `frontend/src/components/ShortcutSetting.vue`

- [ ] **Step 1:替换清单**

| 原类 | 替换 |
|---|---|
| `flex items-center justify-between text-caption` | `a-flex justify="space-between" align="center"` + `text-caption` |

- [ ] **Step 2:验证并提交**

Run: `rg -n "w-\[|w-[0-9]|h-[0-9]|lucide" frontend/src/components/ShortcutSetting.vue` → `npm run build` → commit

```bash
git add frontend/src/components/ShortcutSetting.vue
git commit -m "refactor: 快捷键组件布局类替换"
```

## B8:阶段 B 整体验证

- [ ] **Step 1:全库扫描确认无 Tailwind/Lucide 残留**

Run: `rg -n "lucide|tailwind" frontend/src frontend/package.json frontend/vite.config.ts`
Expected: 无匹配

- [ ] **Step 2:构建与测试**

Run: `npm test`、`npm run build`
Expected: 全部通过

- [ ] **Step 3:视觉核对(需用户确认执行)**

启动 dev server,在 820×600 最小窗口逐个核对四个页面:导航栏激活态、侧边栏、日历、弹窗、抽屉、编辑器工具栏、空态样式。

> **阶段 B 完成判定:** 无 Tailwind/Lucide 残留,构建通过,视觉核对无样式丢失。

---

# 阶段 C:文件导入导出与备份后端化

> 目标:浏览器沙盒约束下,导入/导出/备份全部走后端接口。

## C1:后端导入接口

**Files:**
- Create: `server/handlers_files.go`

- [ ] **Step 1:实现导入 handler**

```go
package server

import (
	"io"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// importFile 接收 multipart 文件,返回其文本内容(限 5MB)。
func importFile(c *gin.Context) {
	file, _, err := c.Request.FormFile("file")
	if err != nil {
		badRequest(c, "缺少文件")
		return
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, 5<<20))
	if err != nil {
		internal(c, "读取文件失败")
		return
	}
	if len(data) == 0 {
		badRequest(c, "文件内容为空")
		return
	}
	// 简单编码探测:优先 UTF-8;非 UTF-8 时尝试 GBK 转 UTF-8
	text := string(data)
	if !isUTF8(data) {
		if u, err := gbkToUTF8(data); err == nil {
			text = u
		}
	}
	OK(c, gin.H{"text": text})
}

func isUTF8(b []byte) bool {
	return strings.ToValidUTF8(string(b), "\uFFFD") == string(b)
}
```

在 `registerMiscRoutes` 或新增 `registerFileRoutes(api)` 中注册:

```go
func registerFileRoutes(r *gin.RouterGroup) {
	r.POST("/files/import", importFile)
}
```

> `gbkToUTF8` 使用 `golang.org/x/text/encoding/simplifiedchinese`(已在间接依赖中);实现:

```go
import "golang.org/x/text/encoding/simplifiedchinese"

func gbkToUTF8(b []byte) (string, error) {
	dec := simplifiedchinese.GBK.NewDecoder()
	u, err := dec.Bytes(b)
	return string(u), err
}
```

- [ ] **Step 2:后端 Word 导出(最小 docx writer)**

新建 `server/docx.go`:

```go
package server

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"html"
	"regexp"
	"strings"
)

var tagRe = regexp.MustCompile(`<[^>]+>`)

// htmlToPlain 去掉标签并还原常见换行块。
func htmlToPlain(h string) string {
	h = strings.ReplaceAll(h, "</p>", "\n")
	h = strings.ReplaceAll(h, "<br>", "\n")
	h = strings.ReplaceAll(h, "<br/>", "\n")
	h = strings.ReplaceAll(h, "</div>", "\n")
	h = tagRe.ReplaceAllString(h, "")
	h = html.UnescapeString(h)
	lines := strings.Split(h, "\n")
	out := make([]string, 0, len(lines))
	for _, l := range lines {
		l = strings.TrimSpace(l)
		if l != "" {
			out = append(out, l)
		}
	}
	return strings.Join(out, "\n")
}

// buildDocx 生成最小 docx(标题 + 段落文本)。
func buildDocx(title, body string) ([]byte, error) {
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	contentTypes := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
	rels := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

	paras := []string{title, ""}
	for _, line := range strings.Split(body, "\n") {
		paras = append(paras, line)
	}
	var doc strings.Builder
	doc.WriteString(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` + "\n")
	doc.WriteString(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>`)
	for _, p := range paras {
		doc.WriteString("<w:p><w:r><w:t xml:space=\"preserve\">")
		doc.WriteString(escapeXML(p))
		doc.WriteString("</w:t></w:r></w:p>")
	}
	doc.WriteString("</w:body></w:document>")

	writeFile := func(name, content string) error {
		f, err := zw.Create(name)
		if err != nil {
			return err
		}
		_, err = f.Write([]byte(content))
		return err
	}
	if err := writeFile("[Content_Types].xml", contentTypes); err != nil {
		return nil, err
	}
	if err := writeFile("_rels/.rels", rels); err != nil {
		return nil, err
	}
	if err := writeFile("word/document.xml", doc.String()); err != nil {
		return nil, err
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func escapeXML(s string) string {
	var b bytes.Buffer
	_ = xml.EscapeText(&b, []byte(s))
	return b.String()
}
```

- [ ] **Step 3:导出与备份 handler**

在 `handlers_files.go` 追加:

```go
import (
	"time"
	"zhixu/data"
)

// exportWord 导出知识文档为 docx。
func exportWord(c *gin.Context) {
	doc, err := data.GetKnowledgeDocument(c.Param("docId"))
	if err != nil || doc == nil {
		notFound(c, "文档不存在")
		return
	}
	content := doc.Content
	if d, derr := data.DecryptContent(content); derr == nil {
		content = d
	}
	blob, err := buildDocx(doc.Title, htmlToPlain(content))
	if err != nil {
		internal(c, "生成 docx 失败")
		return
	}
	c.Header("Content-Disposition", "attachment; filename=\""+doc.Title+".docx\"")
	c.Data(http.StatusOK, "application/vnd.openxmlformats-officedocument.wordprocessingml.document", blob)
}

// backupData 复制 db 与 wal 到 data/backups/ 时间戳目录。
func backupData(c *gin.Context) {
	path, size, err := data.BackupDatabase()
	if err != nil {
		internal(c, "备份失败: "+err.Error())
		return
	}
	OK(c, gin.H{"path": path, "size": size, "at": time.Now().Format(time.RFC3339)})
}

func registerFileRoutes(r *gin.RouterGroup) {
	r.POST("/files/import", importFile)
	r.GET("/files/export-word/:docId", exportWord)
	r.POST("/files/backup", backupData)
}
```

- [ ] **Step 4:data.BackupDatabase 实现**

在 `data/service.go` 末尾追加:

```go
// BackupDatabase 将当前 db 与 wal 复制到 data/backups/zhixu-<ts>/。
func BackupDatabase() (string, int64, error) {
	dataDir := GetDataDir()
	ts := time.Now().Format("20060102-150405")
	dest := filepath.Join(dataDir, "backups", "zhixu-"+ts)
	if err := os.MkdirAll(dest, 0755); err != nil {
		return "", 0, err
	}
	var total int64
	for _, name := range []string{"zhixu.db", "zhixu.db-wal", "zhixu.db-shm"} {
		src := filepath.Join(dataDir, name)
		if _, err := os.Stat(src); err != nil {
			continue
		}
		in, err := os.Open(src)
		if err != nil {
			return "", 0, err
		}
		out, err := os.Create(filepath.Join(dest, name))
		if err != nil {
			in.Close()
			return "", 0, err
		}
		n, err := io.Copy(out, in)
		in.Close()
		out.Close()
		if err != nil {
			return "", 0, err
		}
		total += n
	}
	return dest, total, nil
}
```

在 `data/service.go` 顶部 import 中追加 `io`(若未引入)。

- [ ] **Step 5:测试**

`server/handlers_files_test.go` 中验证:导入接口(multipart 上传)→ 返回 text;备份接口 → 返回 path 且目录存在;导出接口 → 200 且 Content-Type 正确。

Run: `go test ./...`
Expected: PASS

- [ ] **Step 6:提交**

```bash
git add server/handlers_files.go server/docx.go data/service.go
git commit -m "feat: 文件导入/Word 导出/数据备份后端接口"
```

## C2:前端文件能力接入

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue`
- Modify: `frontend/src/views/PersonalNotes.vue`
- Modify: `frontend/src/views/Settings.vue`
- Modify: `frontend/src/api/system.ts`

- [ ] **Step 1:api/system.ts 追加文件方法**

```ts
export const importFile = (file: File) => {
  const fd = new FormData()
  fd.append('file', file)
  return http.post<never, { data: { text: string } }>('/files/import', fd).then(r => r.data.text)
}

export const exportWord = (docId: string) =>
  http.get(`/files/export-word/${docId}`, { responseType: 'blob' }).then((r) => {
    const url = URL.createObjectURL(r.data as Blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${docId}.docx`
    a.click()
    URL.revokeObjectURL(url)
  })

export const backupData = () => http.post<never, { data: { path: string; size: number; at: string } }>('/files/backup').then(r => r.data)
```

> 注:拦截器返回 `resp.data`,blob 场景需在 api 函数内取 `r.data`(Blob)。

- [ ] **Step 2:替换两处 FileReader 导入**

`KnowledgeBase.vue` 约 1008 行与 `PersonalNotes.vue` 约 402 行:删掉 `FileReader` 读取逻辑,改为:

```ts
import * as systemApi from '../api/system'

async function onImportFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    const text = await systemApi.importFile(file)
    // 将 text 插入当前编辑器(沿用原有 insert 逻辑)
    insertText(text)
  } finally {
    input.value = ''
  }
}
```

- [ ] **Step 3:知识文档工具栏加「导出 Word」按钮**

在 `KnowledgeBase.vue` 文档操作区(与删除/重命名同组)加入:

```html
<a-button size="small" @click="onExportWord">导出 Word</a-button>
```

```ts
async function onExportWord() {
  if (!currentDocId.value) return
  await systemApi.exportWord(currentDocId.value)
}
```

- [ ] **Step 4:设置页「导出全部数据」接入备份**

`Settings.vue` 约 239 行的按钮绑定:

```ts
async function onExportAll() {
  const r = await systemApi.backupData()
  message.success(`备份完成:${r.path}`)
}
```

- [ ] **Step 5:验证与提交**

Run: `npm test`、`npm run build`
Expected: 通过

```bash
git add frontend/src/api/system.ts frontend/src/views
git commit -m "feat: 前端接入文件导入/Word 导出/数据备份"
```

> **阶段 C 完成判定:** 导入、导出 Word、备份三个接口可用,前端按钮接线完成,构建通过。

---

# 阶段 D:crypto 正文加密(Argon2id + AES-GCM)

> 目标:实现「可选主密码 + DEK 分层」加密;保存正文加密、读取正文解密;存量明文可迁移;解锁状态驱动前端解锁界面。TDD:先写测试再实现。

## D1:data/crypto.go 实现

**Files:**
- Create: `data/crypto.go`
- Test: `data/crypto_test.go`

- [ ] **Step 1:写失败测试**

```go
package data

import (
	"path/filepath"
	"testing"
)

func TestCrypto(t *testing.T) {
	if err := InitDBTest(filepath.Join(t.TempDir(), "crypto.db")); err != nil {
		t.Fatalf("init: %v", err)
	}
	defer Close()

	t.Run("启用密码模式并往返加解密", func(t *testing.T) {
		if err := EnableEncryption("password", "secret123"); err != nil {
			t.Fatalf("enable: %v", err)
		}
		if err := UnlockWithPassword("secret123"); err != nil {
			t.Fatalf("unlock: %v", err)
		}
		ct, err := EncryptContent("<p>你好,知序</p>")
		if err != nil {
			t.Fatalf("encrypt: %v", err)
		}
		if ct == "<p>你好,知序</p>" || len(ct) < 20 {
			t.Fatalf("密文异常: %q", ct)
		}
		pt, err := DecryptContent(ct)
		if err != nil {
			t.Fatalf("decrypt: %v", err)
		}
		if pt != "<p>你好,知序</p>" {
			t.Fatalf("往返不一致: %q", pt)
		}
	})

	t.Run("错误密码解锁失败", func(t *testing.T) {
		if err := UnlockWithPassword("wrong"); err == nil {
			t.Fatal("错误密码不应解锁成功")
		}
	})

	t.Run("未解锁时加密失败", func(t *testing.T) {
		resetCrypto()
		if err := EnableEncryption("password", "abc123"); err != nil {
			t.Fatalf("enable: %v", err)
		}
		if _, err := EncryptContent("x"); err == nil {
			t.Fatal("未解锁不应能加密")
		}
	})

	t.Run("auto 模式自动密钥", func(t *testing.T) {
		if err := EnableEncryption("auto", ""); err != nil {
			t.Fatalf("enable auto: %v", err)
		}
		if err := InitCrypto(); err != nil {
			t.Fatalf("init auto: %v", err)
		}
		ct, err := EncryptContent("auto 测试")
		if err != nil {
			t.Fatalf("encrypt auto: %v", err)
		}
		pt, err := DecryptContent(ct)
		if err != nil || pt != "auto 测试" {
			t.Fatalf("auto 往返失败: %q %v", pt, err)
		}
	})
}
```

- [ ] **Step 2:运行确认失败**

Run: `go test ./data/ -run TestCrypto`
Expected: FAIL(函数未定义)

- [ ] **Step 3:实现 data/crypto.go**

```go
package data

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"golang.org/x/crypto/argon2"
)

const (
	encPrefix    = "enc:v1:"
	argonTime    = 3
	argonMemory  = 64 * 1024 // 64 MB
	argonThreads = 1
	argonKeyLen  = 32
)

var (
	cryptoMu      sync.RWMutex
	dek           []byte
	cryptoEnabled bool
	cryptoMode    string
)

// autoKeyPath auto 模式的本地密钥文件(exe 同目录 data/zhixu.key)。
func autoKeyPath() string {
	return filepath.Join(GetDataDir(), "zhixu.key")
}

// InitCrypto 读取配置并初始化密钥(auto 模式加载本地密钥;password 模式保持锁定)。
func InitCrypto() error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	enabled, err := GetSetting("crypto.enabled")
	if err != nil {
		return err
	}
	cryptoEnabled = enabled == "1"
	if !cryptoEnabled {
		cryptoMode = ""
		dek = nil
		return nil
	}
	mode, err := GetSetting("crypto.mode")
	if err != nil {
		return err
	}
	cryptoMode = mode
	if mode == "auto" {
		b, err := os.ReadFile(autoKeyPath())
		if err != nil {
			return errors.New("auto 密钥文件缺失: " + err.Error())
		}
		if len(b) != 32 {
			return errors.New("auto 密钥长度异常")
		}
		dek = b
	}
	return nil
}

// CryptoStatus 返回加密状态(供前端)。
func CryptoStatus() map[string]any {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	return map[string]any{
		"enabled":  cryptoEnabled,
		"mode":     cryptoMode,
		"unlocked": len(dek) == 32,
	}
}

// EnableEncryption 启用加密(mode: "password" | "auto")。
func EnableEncryption(mode, password string) error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	newDEK := make([]byte, 32)
	if _, err := rand.Read(newDEK); err != nil {
		return err
	}
	switch mode {
	case "password":
		if len(password) < 6 {
			return errors.New("主密码至少 6 位")
		}
		salt := make([]byte, 16)
		if _, err := rand.Read(salt); err != nil {
			return err
		}
		kek := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
		wrapped, err := aesGCMSeal(kek, newDEK)
		if err != nil {
			return err
		}
		if err := SetSetting("crypto.kek_salt", base64.StdEncoding.EncodeToString(salt)); err != nil {
			return err
		}
		if err := SetSetting("crypto.kek_wrap", base64.StdEncoding.EncodeToString(wrapped)); err != nil {
			return err
		}
	case "auto":
		keyPath := autoKeyPath()
		if err := os.MkdirAll(filepath.Dir(keyPath), 0755); err != nil {
			return err
		}
		if err := os.WriteFile(keyPath, newDEK, 0600); err != nil {
			return err
		}
	default:
		return errors.New("未知加密模式")
	}
	if err := SetSetting("crypto.enabled", "1"); err != nil {
		return err
	}
	if err := SetSetting("crypto.mode", mode); err != nil {
		return err
	}
	if err := SetSetting("crypto.version", "v1"); err != nil {
		return err
	}
	cryptoEnabled = true
	cryptoMode = mode
	dek = newDEK
	return nil
}

// UnlockWithPassword 用主密码还原 DEK(password 模式)。
func UnlockWithPassword(password string) error {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	saltB64, err := GetSetting("crypto.kek_salt")
	if err != nil {
		return err
	}
	wrapB64, err := GetSetting("crypto.kek_wrap")
	if err != nil {
		return err
	}
	salt, err := base64.StdEncoding.DecodeString(saltB64)
	if err != nil {
		return err
	}
	wrapped, err := base64.StdEncoding.DecodeString(wrapB64)
	if err != nil {
		return err
	}
	kek := argon2.IDKey([]byte(password), salt, argonTime, argonMemory, argonThreads, argonKeyLen)
	key, err := aesGCMOpen(kek, wrapped)
	if err != nil {
		return errors.New("主密码错误")
	}
	dek = key
	return nil
}

// EncryptContent 加密正文;空串或未启用时原样返回。
func EncryptContent(plain string) (string, error) {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !cryptoEnabled || plain == "" {
		return plain, nil
	}
	if len(dek) != 32 {
		return "", errors.New("加密未解锁")
	}
	ct, err := aesGCMSeal(dek, []byte(plain))
	if err != nil {
		return "", err
	}
	return encPrefix + base64.StdEncoding.EncodeToString(ct), nil
}

// DecryptContent 解密正文;无前缀视为明文原样返回。
func DecryptContent(cipherText string) (string, error) {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !strings.HasPrefix(cipherText, encPrefix) {
		return cipherText, nil
	}
	if len(dek) != 32 {
		return "", errors.New("加密未解锁")
	}
	raw, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(cipherText, encPrefix))
	if err != nil {
		return "", err
	}
	pt, err := aesGCMOpen(dek, raw)
	if err != nil {
		return "", err
	}
	return string(pt), nil
}

func aesGCMSeal(key, data []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	return gcm.Seal(nonce, nonce, data, nil), nil
}

func aesGCMOpen(key, sealed []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(sealed) < gcm.NonceSize() {
		return nil, errors.New("密文过短")
	}
	nonce, ct := sealed[:gcm.NonceSize()], sealed[gcm.NonceSize():]
	return gcm.Open(nil, nonce, ct, nil)
}

// resetCrypto 仅供测试。
func resetCrypto() {
	cryptoMu.Lock()
	defer cryptoMu.Unlock()
	dek = nil
	cryptoEnabled = false
	cryptoMode = ""
}
```

- [ ] **Step 4:运行测试确认通过**

Run: `go test ./data/ -run TestCrypto`
Expected: PASS

- [ ] **Step 5:明文迁移函数(追加到 crypto.go)**

```go
// MigratePlaintext 将存量明文正文加密并同步快照,返回处理条数。
func MigratePlaintext() (int, error) {
	if err := ensureUnlocked(); err != nil {
		return 0, err
	}
	total := 0
	migrateDocs := func(query, idCol, contentCol string) error {
		rows, err := db.Query(query)
		if err != nil {
			return err
		}
		type rec struct{ id, content string }
		var recs []rec
		for rows.Next() {
			var r rec
			if err := rows.Scan(&r.id, &r.content); err != nil {
				rows.Close()
				return err
			}
			if r.content != "" && !strings.HasPrefix(r.content, encPrefix) {
				recs = append(recs, r)
			}
		}
		rows.Close()
		for _, r := range recs {
			ct, err := EncryptContent(r.content)
			if err != nil {
				return err
			}
			if _, err := db.Exec("UPDATE "+contentCol+" SET content = ? WHERE id = ?", ct, r.id); err != nil {
				return err
			}
			total++
		}
		return nil
	}
	if err := migrateDocs("SELECT id, content FROM knowledge_documents", "knowledge_documents", "knowledge_documents"); err != nil {
		return total, err
	}
	if err := migrateDocs("SELECT id, content FROM diaries", "diaries", "diaries"); err != nil {
		return total, err
	}
	return total, nil
}

func ensureUnlocked() error {
	cryptoMu.RLock()
	defer cryptoMu.RUnlock()
	if !cryptoEnabled {
		return nil // 未启用加密无需迁移
	}
	if len(dek) != 32 {
		return errors.New("加密未解锁")
	}
	return nil
}
```

> 注:`migrateDocs` 中的表名由调用方传入固定值,无注入风险;迁移前 main 负责文件级备份(见阶段 F)。

- [ ] **Step 6:提交**

```bash
git add data/crypto.go data/crypto_test.go
git commit -m "feat: 新增 crypto 模块(AES-GCM + Argon2id 密钥分层)"
```

## D2:service.go 接入加解密钩子

**Files:**
- Modify: `data/service.go`

- [ ] **Step 1:写入路径加密(UpdateKnowledgeDocument)**

在 `UpdateKnowledgeDocument` 的 `updates` 处理处,当包含 `content` 键时,先取明文同步快照、再加密落库。将原更新 SQL 执行前插入:

```go
if v, ok := updates["content"]; ok {
	plain, _ := v.(string)
	enc, err := EncryptContent(plain)
	if err != nil {
		return err
	}
	updates["content"] = enc
	// 快照同步(阶段 E 实现后启用)
	_ = syncDocSnapshot(id, plain, updates["title"])
}
```

> 说明:此步先保留 `syncDocSnapshot` 为待实现占位(阶段 E 定义),D2 提交前先在 data/search.go 提供空实现避免编译失败;或本步先只做加密,快照在 E 阶段接入。

- [ ] **Step 2:读取路径解密**

`GetKnowledgeDocument`、`ListKnowledgeDocuments`、`ListAllKnowledgeDocuments`、`ListDiariesByNotebook`、`ListDiariesByTag`、`FindDiary` 的返回对象,对 `Content` 字段统一处理。在各自 `return` 前插入:

```go
// 解密正文(明文原样返回)
if d, err := DecryptContent(doc.Content); err == nil {
	doc.Content = d
}
```

建议抽公共函数放在 service.go:

```go
func decryptDocContent(d *KnowledgeDocument) {
	if d == nil {
		return
	}
	if plain, err := DecryptContent(d.Content); err == nil {
		d.Content = plain
	}
}

func decryptDiaryContent(d *Diary) {
	if d == nil {
		return
	}
	if plain, err := DecryptContent(d.Content); err == nil {
		d.Content = plain
	}
}
```

在列表扫描函数 `scanKnowledgeDocs` / `scanDiaries` 中逐条调用。

- [ ] **Step 3:UpdateDiary 同样加密正文**

在 `UpdateDiary` 的 updates 处理处加入与 Step 1 相同逻辑(明文快照键为 diary)。

- [ ] **Step 4:运行测试**

Run: `go test ./...`
Expected: PASS(加密未启用时加解密均为原样返回,既有测试不受影响)

- [ ] **Step 5:提交**

```bash
git add data/service.go
git commit -m "feat: 正文保存加密与读取解密接入 data 层"
```

## D3:crypto API 与前端解锁

**Files:**
- Modify: `server/handlers_misc.go`
- Create: `frontend/src/api/crypto.ts`
- Create: `frontend/src/components/UnlockScreen.vue`
- Modify: `frontend/src/App.vue`
- Modify: `frontend/src/views/Settings.vue`

- [ ] **Step 1:后端 crypto handler(追加到 handlers_misc.go)**

```go
type cryptoEnableReq struct {
	Mode     string `json:"mode"`
	Password string `json:"password"`
}

func registerCryptoRoutes(r *gin.RouterGroup) {
	r.GET("/crypto/status", cryptoStatus)
	r.POST("/crypto/unlock", cryptoUnlock)
	r.POST("/crypto/enable", cryptoEnable)
}

func cryptoStatus(c *gin.Context) {
	OK(c, data.CryptoStatus())
}

func cryptoUnlock(c *gin.Context) {
	var req cryptoEnableReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Password == "" {
		badRequest(c, "请输入主密码")
		return
	}
	if err := data.UnlockWithPassword(req.Password); err != nil {
		Fail(c, http.StatusForbidden, "unlock_failed", err.Error())
		return
	}
	OK(c, data.CryptoStatus())
}

func cryptoEnable(c *gin.Context) {
	var req cryptoEnableReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.EnableEncryption(req.Mode, req.Password); err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, data.CryptoStatus())
}
```

在 `NewRouter` 中追加 `registerCryptoRoutes(api)`。

- [ ] **Step 2:前端 api/crypto.ts**

```ts
import { http } from './client'

export interface CryptoStatus {
  enabled: boolean
  mode: 'password' | 'auto' | ''
  unlocked: boolean
}

export const getCryptoStatus = () => http.get<never, { data: CryptoStatus }>('/crypto/status').then(r => r.data)
export const unlock = (password: string) =>
  http.post<never, { data: CryptoStatus }>('/crypto/unlock', { password }).then(r => r.data)
export const enableEncryption = (mode: string, password: string) =>
  http.post<never, { data: CryptoStatus }>('/crypto/enable', { mode, password }).then(r => r.data)
```

- [ ] **Step 3:解锁界面组件 UnlockScreen.vue**

```vue
<script lang="ts" setup>
import {ref} from 'vue'
import {message} from 'ant-design-vue'
import {unlock} from '../api/crypto'

const emit = defineEmits<{ (e: 'unlocked'): void }>()
const password = ref('')
const loading = ref(false)

async function onSubmit() {
  if (!password.value) return
  loading.value = true
  try {
    await unlock(password.value)
    emit('unlocked')
  } catch {
    // 拦截器已提示错误
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="unlock-mask">
    <a-card class="unlock-card" :bordered="false">
      <h2 class="text-h3">知序已加密</h2>
      <p class="text-caption">请输入主密码解锁笔记内容</p>
      <a-input-password v-model:value="password" placeholder="主密码" @pressEnter="onSubmit" />
      <a-button type="primary" block :loading="loading" @click="onSubmit">解锁</a-button>
    </a-card>
  </div>
</template>

<style scoped>
.unlock-mask {
  position: fixed;
  inset: 0;
  z-index: 1000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--ant-color-bg-layout);
}
.unlock-card {
  width: 360px;
}
.unlock-card :deep(h2) {
  margin-bottom: 4px;
}
.unlock-card :deep(p) {
  margin: 0 0 16px;
}
.unlock-card :deep(.ant-input-affix-wrapper) {
  margin-bottom: 12px;
}
</style>
```

- [ ] **Step 4:App.vue 启动检查加密状态**

```ts
import {ref} from 'vue'
import * as cryptoApi from './api/crypto'

const locked = ref(false)

onMounted(async () => {
  try {
    const s = await cryptoApi.getCryptoStatus()
    locked.value = s.enabled && !s.unlocked
  } catch {
    locked.value = false
  }
  // ...原有初始化
})
```

模板在根 `a-config-provider` 内部最外层追加:

```html
<UnlockScreen v-if="locked" @unlocked="locked = false" />
```

- [ ] **Step 5:设置页加密设置项**

`Settings.vue` 增加「安全」分组:`a-switch` 控制加密开关,启用时 `a-modal` 输入主密码(二次确认),模式固定 password;已启用时提供「修改主密码」(先验证旧密码再设置新密码,后端按需补充 `POST /api/crypto/change-password`,本计划按 YAGNI 仅在设置项确认后实现)。

- [ ] **Step 6:验证与提交**

Run: `go test ./...`、`npm run build`
Expected: 通过

```bash
git add server/handlers_misc.go frontend/src/api/crypto.ts frontend/src/components/UnlockScreen.vue frontend/src/App.vue frontend/src/views/Settings.vue
git commit -m "feat: 加密状态接口与前端解锁界面"
```

> **阶段 D 完成判定:** 加密测试通过;启用密码加密后重启进入解锁界面;正文往返一致;存量明文可迁移。

---

# 阶段 E:search 全文检索(FTS5 + 快照)

> 目标:正文保存时同步 search_snapshot 与 FTS5 虚拟表;提供 /api/search;前端知识页搜索框可跳转文档。

## E1:建表与同步

**Files:**
- Modify: `data/database.go`
- Create: `data/search.go`
- Test: `data/search_test.go`

- [ ] **Step 1:写失败测试**

```go
package data

import (
	"path/filepath"
	"testing"
)

func TestSearch(t *testing.T) {
	if err := InitDBTest(filepath.Join(t.TempDir(), "search.db")); err != nil {
		t.Fatalf("init: %v", err)
	}
	defer Close()

	t.Run("快照同步与中文检索", func(t *testing.T) {
		if err := UpsertSnapshot("knowledge", "doc1", "Go 并发模型", "goroutine 与 channel 是 Go 语言并发模型的核心概念"); err != nil {
			t.Fatalf("upsert: %v", err)
		}
		got, err := Search("并发模型")
		if err != nil {
			t.Fatalf("search: %v", err)
		}
		if len(got) != 1 || got[0].DocID != "doc1" {
			t.Fatalf("期望命中 doc1,got %+v", got)
		}
	})

	t.Run("短词 LIKE 兜底", func(t *testing.T) {
		got, err := Search("Go")
		if err != nil {
			t.Fatalf("search short: %v", err)
		}
		found := false
		for _, r := range got {
			if r.DocID == "doc1" {
				found = true
			}
		}
		if !found {
			t.Fatalf("短词应命中,got %+v", got)
		}
	})

	t.Run("删除快照", func(t *testing.T) {
		if err := DeleteSnapshot("knowledge", "doc1"); err != nil {
			t.Fatalf("delete: %v", err)
		}
		got, _ := Search("并发")
		if len(got) != 0 {
			t.Fatalf("删除后应无结果,got %+v", got)
		}
	})
}
```

- [ ] **Step 2:运行确认失败 → database.go migrate() 追加建表**

在 `migrate()` 的 schema 末尾追加:

```sql
CREATE TABLE IF NOT EXISTS search_snapshot (
	doc_type   TEXT NOT NULL,
	doc_id     TEXT NOT NULL,
	title      TEXT NOT NULL DEFAULT '',
	plain_text TEXT NOT NULL DEFAULT '',
	updated_at TEXT NOT NULL,
	PRIMARY KEY (doc_type, doc_id)
);

CREATE VIRTUAL TABLE IF NOT EXISTS search_snapshot_fts USING fts5(
	doc_type UNINDEXED,
	doc_id UNINDEXED,
	title,
	plain_text,
	tokenize='trigram'
);
```

- [ ] **Step 3:实现 data/search.go**

```go
package data

import (
	"errors"
	"regexp"
	"strings"
	"time"
)

type SearchResult struct {
	DocType string `json:"docType"`
	DocID   string `json:"docId"`
	Title   string `json:"title"`
	Snippet string `json:"snippet"`
}

// UpsertSnapshot 同步快照表与 FTS 表(先删后插,保证幂等)。
func UpsertSnapshot(docType, docID, title, plainText string) error {
	now := time.Now().Format(time.RFC3339)
	if _, err := db.Exec(
		`INSERT INTO search_snapshot (doc_type, doc_id, title, plain_text, updated_at)
		 VALUES (?, ?, ?, ?, ?)
		 ON CONFLICT(doc_type, doc_id) DO UPDATE SET
		   title = excluded.title, plain_text = excluded.plain_text, updated_at = excluded.updated_at`,
		docType, docID, title, plainText, now,
	); err != nil {
		return err
	}
	if _, err := db.Exec("DELETE FROM search_snapshot_fts WHERE doc_type = ? AND doc_id = ?", docType, docID); err != nil {
		return err
	}
	_, err := db.Exec(
		"INSERT INTO search_snapshot_fts (doc_type, doc_id, title, plain_text) VALUES (?, ?, ?, ?)",
		docType, docID, title, plainText,
	)
	return err
}

// DeleteSnapshot 删除快照与 FTS 记录。
func DeleteSnapshot(docType, docID string) error {
	if _, err := db.Exec("DELETE FROM search_snapshot WHERE doc_type = ? AND doc_id = ?", docType, docID); err != nil {
		return err
	}
	_, err := db.Exec("DELETE FROM search_snapshot_fts WHERE doc_type = ? AND doc_id = ?", docType, docID)
	return err
}

var ftsSpecial = regexp.MustCompile(`["*\-()]`)

// Search 全文检索:3 字及以上走 FTS5 trigram,短词 LIKE 兜底。
func Search(q string) ([]SearchResult, error) {
	q = strings.TrimSpace(q)
	if q == "" {
		return []SearchResult{}, nil
	}
	runes := []rune(q)
	if len(runes) >= 3 {
		escaped := ftsSpecial.ReplaceAllString(q, " ")
		rows, err := db.Query(
			`SELECT doc_type, doc_id, title, plain_text FROM search_snapshot_fts
			 WHERE search_snapshot_fts MATCH ? ORDER BY rank LIMIT 50`, escaped,
		)
		if err == nil {
			defer rows.Close()
			var out []SearchResult
			for rows.Next() {
				var r SearchResult
				var body string
				if err := rows.Scan(&r.DocType, &r.DocID, &r.Title, &body); err != nil {
					return nil, err
				}
				r.Snippet = snippet(body, q, 80)
				out = append(out, r)
			}
			return out, rows.Err()
		}
		// FTS 查询失败(如空查询)降级 LIKE
	}
	like := "%" + q + "%"
	rows, err := db.Query(
		`SELECT doc_type, doc_id, title, plain_text FROM search_snapshot
		 WHERE title LIKE ? OR plain_text LIKE ? LIMIT 50`, like, like,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []SearchResult
	for rows.Next() {
		var r SearchResult
		var body string
		if err := rows.Scan(&r.DocType, &r.DocID, &r.Title, &body); err != nil {
			return nil, err
		}
		r.Snippet = snippet(body, q, 80)
		out = append(out, r)
	}
	return out, rows.Err()
}

// snippet 截取命中词附近的摘要。
func snippet(body, q string, max int) string {
	idx := strings.Index(body, q)
	if idx < 0 {
		idx = 0
	}
	start := idx - max/2
	if start < 0 {
		start = 0
	}
	end := start + max
	if end > len(body) {
		end = len(body)
	}
	s := body[start:end]
	if start > 0 {
		s = "…" + s
	}
	if end < len(body) {
		s += "…"
	}
	return s
}

// 供 service 调用:同步文档快照(正文保存后)。
func syncDocSnapshot(docID, plainText string, title any) error {
	t, _ := title.(string)
	return UpsertSnapshot("knowledge", docID, t, plainText)
}

// 供 service 调用:同步日记快照。
func syncDiarySnapshot(diaryID, plainText string, title any) error {
	t, _ := title.(string)
	return UpsertSnapshot("diary", diaryID, t, plainText)
}

var _ = errors.New // 占位避免未使用导入
```

- [ ] **Step 4:service.go 删除联动与标题同步**

`DeleteKnowledgeDocument` 中删除文档后追加 `_ = DeleteSnapshot("knowledge", id)`;`DeleteDiary` 中追加 `_ = DeleteSnapshot("diary", id)`;`UpdateDiary` 的标题/正文更新处追加 `_ = syncDiarySnapshot(id, plain, updates["title"])`。

- [ ] **Step 5:运行测试确认通过**

Run: `go test ./data/ -run TestSearch`
Expected: PASS

- [ ] **Step 6:提交**

```bash
git add data/database.go data/search.go data/search_test.go data/service.go
git commit -m "feat: 新增 FTS5 全文检索与快照同步"
```

## E2:检索 API 与前端搜索框

**Files:**
- Modify: `server/handlers_misc.go`
- Modify: `frontend/src/api/knowledge.ts`
- Modify: `frontend/src/views/KnowledgeBase.vue`

- [ ] **Step 1:后端检索 handler**

```go
func searchAll(c *gin.Context) {
	q := c.Query("q")
	if q == "" {
		OK(c, []data.SearchResult{})
		return
	}
	results, err := data.Search(q)
	if err != nil {
		internal(c, "检索失败")
		return
	}
	OK(c, results)
}

// 在 registerMiscRoutes 中追加:
// r.GET("/search", searchAll)
```

- [ ] **Step 2:前端 api 与搜索框**

`frontend/src/api/knowledge.ts` 追加:

```ts
export interface SearchResult {
  docType: 'knowledge' | 'diary'
  docId: string
  title: string
  snippet: string
}

export const searchAll = (q: string) =>
  http.get<never, { data: SearchResult[] }>('/search', { params: { q } }).then(r => r.data)
```

`KnowledgeBase.vue` 顶部工具栏加搜索输入框:

```html
<a-input-search
  v-model:value="searchText"
  placeholder="搜索知识库(≥2 字)"
  allow-clear
  style="width: 220px"
  @search="onSearch"
/>
```

```ts
import {searchAll, type SearchResult} from '../api/knowledge'

const searchText = ref('')
const searchResults = ref<SearchResult[]>([])

async function onSearch() {
  const q = searchText.value.trim()
  if (q.length < 2) return
  searchResults.value = await searchAll(q)
}

function openSearchResult(r: SearchResult) {
  // 知识文档:加载并切换 tab;日记:跳转对应笔记本与日期(沿用现有跳转逻辑)
  if (r.docType === 'knowledge') {
    openDocumentById(r.docId)
  } else {
    navigateToDiary(r.docId)
  }
}
```

结果用 `a-popover` 或下方 `a-list` 展示(title + snippet,点击 `openSearchResult`)。

- [ ] **Step 3:验证与提交**

Run: `go test ./...`、`npm run build`
Expected: 通过

```bash
git add server/handlers_misc.go frontend/src/api/knowledge.ts frontend/src/views/KnowledgeBase.vue
git commit -m "feat: 全文检索接口与知识页搜索入口"
```

> **阶段 E 完成判定:** 检索测试通过;保存正文后可在知识页搜索到;短词可命中;删除文档后结果消失。

---

# 阶段 F:托盘 / 浏览器拉起 / 热键联动 / main 编排

> 目标:systray 常驻;启动自动拉起 Edge/Chrome App 窗口;Ctrl+Shift+X 唤起界面;托盘「打开界面 / 备份数据库 / 退出」;退出时完整回收资源。

## F1:browser 包(Edge/Chrome 探测与拉起)

**Files:**
- Create: `browser/browser.go`

- [ ] **Step 1:实现**

```go
package browser

import (
	"os/exec"
	"runtime"
)

var edgeCandidates = []string{
	`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
	`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
}

var chromeCandidates = []string{
	`C:\Program Files\Google\Chrome\Application\chrome.exe`,
	`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
}

// FindExecutable 返回可用的浏览器路径;优先 Edge,其次 Chrome,都没有返回 ""。
func FindExecutable() string {
	for _, p := range edgeCandidates {
		if fileExists(p) {
			return p
		}
	}
	for _, p := range chromeCandidates {
		if fileExists(p) {
			return p
		}
	}
	return ""
}

// OpenAppWindow 以无边框 App 模式打开 url;无 Edge/Chrome 时退回默认浏览器。
func OpenAppWindow(url string) error {
	if exe := FindExecutable(); exe != "" {
		cmd := exec.Command(exe, "--app="+url, "--window-size=1280,820")
		return cmd.Start()
	}
	return openDefaultBrowser(url)
}

func openDefaultBrowser(url string) error {
	if runtime.GOOS == "windows" {
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	}
	return exec.Command("xdg-open", url).Start()
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}
```

> 注:需在 import 中补充 `"os"`。

- [ ] **Step 2:测试(路径探测逻辑)**

`browser/browser_test.go`:验证 `FindExecutable()` 在 Windows 上至少返回一个候选路径或空串(不崩溃);`OpenAppWindow("http://127.0.0.1:17321")` 返回 nil 或可执行错误(不实际等待进程)。

Run: `go test ./browser/`
Expected: PASS

- [ ] **Step 3:提交**

```bash
git add browser/browser.go browser/browser_test.go
git commit -m "feat: 浏览器探测与 App 模式拉起"
```

## F2:tray 包(systray 常驻)

**Files:**
- Create: `tray/tray.go`
- Create: `tray/icon.ico`(复制自 `build/windows/icon.ico`)
- Create: `tray/icon_windows.go`

- [ ] **Step 1:准备图标并实现**

```powershell
New-Item -ItemType Directory -Force 'tray' | Out-Null
Copy-Item 'build/windows/icon.ico' 'tray/icon.ico'
```

`tray/icon_windows.go`:

```go
//go:build windows

package tray

import _ "embed"

//go:embed icon.ico
var iconData []byte
```

`tray/tray.go`:

```go
package tray

import (
	"github.com/getlantern/systray"
)

// Run 启动托盘并阻塞;onOpen/onBackup/onQuit 为菜单回调。
func Run(onOpen, onBackup, onQuit func()) {
	systray.Run(
		func() {
			systray.SetTitle("知序")
			systray.SetTooltip("知序 - 本地知识管理")
			if len(iconData) > 0 {
				systray.SetIcon(iconData)
			}
			mOpen := systray.AddMenuItem("打开界面", "打开知序窗口")
			mBackup := systray.AddMenuItem("备份数据库", "备份到 data/backups")
			systray.AddSeparator()
			mQuit := systray.AddMenuItem("退出", "完整退出知序")
			go func() {
				for {
					select {
					case <-mOpen.ClickedCh:
						if onOpen != nil {
							onOpen()
						}
					case <-mBackup.ClickedCh:
						if onBackup != nil {
							onBackup()
						}
					case <-mQuit.ClickedCh:
						if onQuit != nil {
							onQuit()
						}
					}
				}
			}()
		},
		func() {},
	)
}
```

> 非 Windows 平台 `iconData` 无定义:`tray/tray.go` 中改用 `var iconData []byte` 并在 `tray_icon_other.go`(build tag `!windows`)提供空值,保证跨平台编译。示例:

```go
//go:build !windows

package tray

var iconData []byte
```

- [ ] **Step 2:提交**

```bash
git add tray/
git commit -m "feat: 新增 systray 系统托盘"
```

## F3:main.go 重写(编排)

**Files:**
- Modify: `main.go`(整文件替换)
- Modify: `hotkey_windows.go`(仅回调语义)
- Modify: `hotkey_other.go`(保持)
- Modify: `server/server.go`(如需要暴露端口常量)

- [ ] **Step 1:重写 main.go**

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"zhixu/browser"
	"zhixu/data"
	"zhixu/server"
	"zhixu/tray"
)

const (
	listenAddr = "127.0.0.1:17321"
	appURL     = "http://127.0.0.1:17321"
)

var (
	httpServer *http.Server
	lastOpenAt time.Time
)

func main() {
	// 单实例:端口已被本程序占用 → 唤起浏览器后退出
	if alreadyRunning() {
		_ = browser.OpenAppWindow(appURL)
		return
	}

	if err := data.InitDB(); err != nil {
		fatal("数据库初始化失败", err)
	}
	defer data.Close()

	if err := data.InitCrypto(); err != nil {
		fatal("加密模块初始化失败", err)
	}

	// 启用加密时:先文件级备份,再迁移存量明文
	if st := data.CryptoStatus(); st["enabled"].(bool) {
		if _, _, err := data.BackupDatabase(); err == nil {
			if _, err := data.MigratePlaintext(); err != nil {
				fatal("明文迁移失败", err)
			}
		}
	}

	// 启动时清理历史空日记(沿用原逻辑)
	_ = data.CleanAllEmptyDiaries(time.Now().Format("2006-01-02"))

	router := server.NewRouter(nil)
	httpServer = &http.Server{Addr: listenAddr, Handler: router}
	server.SetWindowActions(openWindow, setWindowHotkey)
	go func() {
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("HTTP 服务启动失败", err)
		}
	}()

	waitReady()
	_ = browser.OpenAppWindow(appURL)

	// 全局热键 Ctrl+Shift+X:唤起界面
	mods, vk := keyToModsVk([]string{"ctrl", "shift", "x"})
	if err := registerWindowHotkey(mods, vk, openWindow); err != nil {
		logError("热键注册失败", err)
	}

	// 托盘常驻(阻塞)
	tray.Run(openWindow, doBackup, doQuit)
}

// openWindow 唤起界面(10 秒内幂等)。
func openWindow() {
	if time.Since(lastOpenAt) < 10*time.Second {
		return
	}
	lastOpenAt = time.Now()
	if err := browser.OpenAppWindow(appURL); err != nil {
		logError("打开浏览器失败", err)
	}
}

// setWindowHotkey 供设置页修改热键。
func setWindowHotkey(keys []string) error {
	mods, vk := keyToModsVk(keys)
	if vk == 0 || mods == 0 {
		unregisterWindowHotkey()
		return nil
	}
	return registerWindowHotkey(mods, vk, openWindow)
}

func doBackup() {
	if _, _, err := data.BackupDatabase(); err != nil {
		logError("备份数据库失败", err)
	}
}

func doQuit() {
	unregisterWindowHotkey()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if httpServer != nil {
		_ = httpServer.Shutdown(ctx)
	}
	data.Close()
	os.Exit(0)
}

func alreadyRunning() bool {
	client := &http.Client{Timeout: 500 * time.Millisecond}
	resp, err := client.Get(appURL + "/api/system/health")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func waitReady() {
	for i := 0; i < 50; i++ {
		if alreadyRunning() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func fatal(msg string, err error) {
	logError(msg, err)
	os.Exit(1)
}

func logError(msg string, err error) {
	dir := data.GetDataDir()
	_ = os.MkdirAll(dir, 0755)
	f, ferr := os.OpenFile(filepath.Join(dir, "error.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if ferr == nil {
		_, _ = fmt.Fprintf(f, "%s %s: %v\n", time.Now().Format(time.RFC3339), msg, err)
		_ = f.Close()
	}
}
```

- [ ] **Step 2:删除 app.go,移除 Wails 引用**

`main.go` 不再 import wails;删除 `app.go`(先备份):

```powershell
Copy-Item 'app.go' '.trash/2026-08-07/app.go.bak'
Remove-Item 'app.go'
```

`go.mod` 移除 `github.com/wailsapp/wails/v2` 及全部 Wails 间接依赖:

Run: `go mod tidy`
Expected: go.mod 只保留 gin/systray/modernc/uuid/x-crypto 及其传递依赖

- [ ] **Step 3:编译验证**

Run: `go build ./...`、`go vet ./...`
Expected: 无错误

- [ ] **Step 4:冒烟(需用户确认执行)**

运行 `go run .`:托盘图标出现,Edge App 窗口打开,关闭窗口后进程仍在托盘,点「打开界面」重新拉起,「备份数据库」生成 data/backups/ 时间戳目录,「退出」结束进程与热键。

- [ ] **Step 5:提交**

```bash
git add main.go go.mod go.sum hotkey_windows.go
git commit -m "feat: main 编排重构——Gin 服务/托盘/热键/浏览器拉起"
```

> **阶段 F 完成判定:** 单实例唤起、托盘三菜单、热键、退出回收全部可用;`go.mod` 无 Wails 依赖。

---

# 阶段 G:构建交付与文档收尾

> 目标:清理 Wails 残留文件,输出单 exe,更新工程文档,完成全量验证。

## G1:删除 Wails 专属文件(先备份)

**Files:**
- Delete: `wails.json`
- Delete: `build/windows/wails.exe.manifest`、`build/windows/info.json`、`build/windows/installer/`
- Delete: `build/darwin/`(Wails 资源)
- Delete: `debug_server.py`
- Modify: `.gitignore`(确认 build/bin 忽略)

- [ ] **Step 1:备份并删除**

```powershell
$bak = '.trash/2026-08-07'
Copy-Item 'wails.json' "$bak/wails.json.bak"
Copy-Item -Recurse 'build/windows' "$bak/build-windows"
Copy-Item -Recurse 'build/darwin' "$bak/build-darwin"
Copy-Item 'debug_server.py' "$bak/debug_server.py.bak"
Remove-Item 'wails.json'
Remove-Item -Recurse -Force 'build/windows/wails.exe.manifest','build/windows/info.json','build/windows/installer'
Remove-Item -Recurse -Force 'build/darwin'
Remove-Item 'debug_server.py'
```

> `build/windows/icon.ico` 已在 F2 复制到 `tray/icon.ico`,备份后一并保留 build/windows 结构或仅保留 icon。

- [ ] **Step 2:提交**

```bash
git add -A -- wails.json build/windows build/darwin debug_server.py .gitignore
git commit -m "chore: 清理 Wails 专属文件与调试脚本"
```

## G2:单 exe 构建

- [ ] **Step 1:前端构建 + Go 打包**

```powershell
cd frontend
npm run build
cd ..
go build -ldflags "-H windowsgui -s -w" -o build/bin/知序.exe .
```

Expected: `build/bin/知序.exe` 生成,复制该 exe 到空目录运行后自动创建 `data/` 并打开 Edge 窗口。

- [ ] **Step 2:验证无运行时依赖**

检查 exe 大小与依赖:

Run: `Get-Item build/bin/知序.exe | Select Length`
Expected: 单文件(约 20–40MB),目录内除 exe 外无需 WebView2 运行时。

- [ ] **Step 3:提交构建配置(不提交产物)**

```bash
git add build/
git commit -m "build: 原生 go build 单 exe 打包链路"
```

## G3:文档更新

**Files:**
- Modify: `README.md`
- Modify: `AGENTS.md`

- [ ] **Step 1:README 更新要点**

- 技术栈表:Wails v2 → Go + Gin + systray + 浏览器(Edge/Chrome App 模式);移除 WebView2;前端移除 Tailwind/Lucide;
- 目录结构:删除 `app.go`、`wails.json`,新增 `server/`、`crypto`(data 内)、`search`(data 内)、`browser/`、`tray/`;
- 数据层章节追加 search_snapshot 表(11 张表)与加密说明;
- 常用命令:`wails dev/build` → `go run .` / `go build -ldflags "-H windowsgui -s -w" -o build/bin/知序.exe .`;前端 `npm run dev`(代理到 17321);
- 架构说明:`store → api(axios) → Gin handler → data`;
- 新增「加密」「全文检索」「托盘/热键」章节。

- [ ] **Step 2:AGENTS.md 更新要点**

- 「架构基线」:桌面框架改为 Go + Gin(仅 127.0.0.1)+ Edge/Chrome App 模式 + systray;移除 Wails 描述;
- 「绑定层(Wails 调用链)」改为「服务层(REST API 调用链)」:`store → api(axios) → Gin handler → data`,新增接口遵循相同模式;
- 数据层:10 张表 → 11 张表(加 search_snapshot)+ FTS5;
- 测试与验证:补充加密/检索测试说明;验证方式仍按「执行前询问用户」;
- 构建与交付:删除 `wails build`,改为原生 go build;
- 删除文件前备份 `.trash/` 规则保持不变。

- [ ] **Step 3:提交**

```bash
git add README.md AGENTS.md
git commit -m "docs: 更新 README 与协作规范为 Gin+托盘+浏览器架构"
```

## G4:全量验证(需用户确认执行)

- [ ] **Step 1:自动化验证**

Run: `go vet ./...`、`go test ./...`、`npm test`、`npm run build`
Expected: 全部通过

- [ ] **Step 2:Playwright 适配与执行**

将 `frontend/tests/` 与 `frontend/verify-*.mjs` 中指向旧地址(wails dev / vite 5173)的 baseURL 改为 `http://127.0.0.1:17321`,重跑四个模块的集成脚本(需后端 `go run .` 运行中)。

Run: `node frontend/verify-knowledge-context-menu.mjs` 等
Expected: 截图与断言通过

- [ ] **Step 3:手动冒烟清单**

1. 双击 exe → Edge App 窗口打开,托盘图标出现;
2. 四模块 CRUD、编辑器、双链、导出 Word、导入 md 可用;
3. 设置页启用主密码 → 重启进入解锁界面 → 解锁后正文正常;
4. 知识页搜索关键词命中并跳转;
5. 托盘「备份数据库」生成时间戳目录;「退出」后任务管理器无残留进程;
6. 热键 Ctrl+Shift+X 关闭窗口后唤起界面;
7. 复制 exe 到另一台未装 WebView2 的机器(或清理 WebView2 目录)可运行。

- [ ] **Step 4:最终提交**

```bash
git add -A
git commit -m "chore: 重构交付验证与收尾"
```

> **阶段 G 完成判定:** 单 exe 可运行、全量验证通过、文档与规范同步更新。

---

# 计划自审记录

## 规格覆盖检查

- 移除 Wails/WebView2 → F3、G1 ✅
- Go+Gin 本地服务 + go:embed → A1 ✅
- systray 托盘(打开/备份/退出)→ F2/F3 ✅
- Edge/Chrome App 模式拉起 → F1/F3 ✅
- 复用 data 层/10 表/迁移/测试 → 全程未动核心逻辑,各阶段回归 ✅
- 全局热键保留与语义调整 → F3 ✅
- yuque-editor-core 保留 → 前端未动编辑器 ✅
- crypto(AES-GCM + Argon2id)→ D1–D3 ✅
- search(FTS5 + 快照表)→ E1–E2 ✅
- 前端精简(Tailwind/Lucide 移除、a-flex/a-row、antd cssVar)→ B1–B8 ✅
- wailsjs/mock 删除 → A7 ✅
- axios 改造 → A6 ✅
- 文件导入导出/备份迁移后端 → C1–C2 ✅
- 原生 go build 单 exe → G2 ✅
- README/AGENTS.md 更新 → G3 ✅

## 占位符检查

- 无 TBD/TODO/「实现细节后续补充」;
- 「修改主密码」明确标注按 YAGNI 仅在设置项确认后实现(范围外项,已声明);
- `syncDocSnapshot` 在 D2 先行占位、E1 落地,依赖顺序已注明。

## 类型一致性检查

- `data.SearchResult`(E1)与前端 `SearchResult`(E2)字段一致(docType/docId/title/snippet);
- `CryptoStatus`(D3)后端 map 键 enabled/mode/unlocked 与前端接口类型一致;
- `data.BackupDatabase()` 返回 `(string, int64, error)` 与 C1 使用一致;
- `server.SetWindowActions` 签名与 main 注入的 `openWindow/setWindowHotkey` 一致。
