# 知识模块左侧目录栏重构 — 后端实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为知识模块目录栏重构落地后端能力:账套隔离(`book`)、文档手动排序(`sort_order`)、回收站/已归档(软删除 + 分页列表 + 批量操作)、快捷访问持久化,并提供 REST API 与完整 Go 测试。

**Architecture:** 数据层沿用 `data` 包现有模式(`migrate()` 增量 `ensureColumn` + 服务函数 + `InitDBTest(t.TempDir())` 测试);在 `service.go` 的 Knowledge 区段扩展软删除/归档/排序/快捷访问服务;`server/handlers_knowledge.go` 扩展请求模型与路由。删除语义从物理删除改为软删除(移入回收站),现有 DELETE 接口行为随之一致变更。

**Tech Stack:** Go 1.25+ / Gin v1.12 / modernc.org/sqlite(SQLite, WAL)。

**设计文档:** `docs/superpowers/specs/2026-08-13-knowledge-sidebar-refactor-design.md`

**前置约定(必须遵守)**

1. 所有 SQL 参数化,禁止字符串拼接。
2. 每个任务:先写失败测试 → 跑失败 → 最小实现 → 跑通过 → 提交。
3. 提交信息 Conventional Commits + 中文描述。
4. 涉及修改现有函数签名时,同步更新全部调用点(`data/crypto_test.go`、`server/handlers_knowledge.go`、`server/handlers_knowledge_test.go`),保证 `go test ./...` 全绿。
5. 本计划完成后,现有前端(未改造)仍可工作:旧接口无 `book` 参数时后端默认 `work` 账套。

---

## 文件结构总览

**修改**

- `data/models.go` — KnowledgeCategory/KnowledgeDocument 扩展字段;新增 QuickAccess、TrashItem、PagedItems、KnowledgeSummary
- `data/database.go` — migrate() 增量列、新表、索引、存量 backfill;ensureColumn 返回是否新增
- `data/service.go` — Knowledge CRUD 按账套过滤;软删除/恢复/归档/彻底删除/清空;排序与移动;快捷访问;分页列表
- `server/handlers_knowledge.go` — knowledgeReq 扩展;新路由与 handler

**新增**

- `data/knowledge_sidebar_test.go` — 数据层全部新能力测试(package data)
- `server/handlers_knowledge_sidebar_test.go` — API 冒烟测试(package server)

---

# Task 1: 数据模型与迁移

**Files:**
- Modify: `data/models.go`
- Modify: `data/database.go`
- Create: `data/knowledge_sidebar_test.go`

- [ ] **Step 1: 写迁移与模型失败测试**

在 `data/knowledge_sidebar_test.go` 新建:

```go
package data

import (
	"path/filepath"
	"testing"
	"time"
)

// TestKnowledgeSidebarMigration 验证新列、新表与存量数据 backfill
func TestKnowledgeSidebarMigration(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "test.db")
	if err := InitDBTest(dbPath); err != nil {
		t.Fatalf("init test db: %v", err)
	}
	defer Close()

	cols := map[string][]string{
		"knowledge_categories": {"book", "deleted_at", "archived_at"},
		"knowledge_documents":  {"book", "deleted_at", "archived_at", "sort_order"},
	}
	for tbl, want := range cols {
		for _, col := range want {
			if !columnExists(tbl, col) {
				t.Errorf("column %s.%s missing", tbl, col)
			}
		}
	}

	var cnt int
	if err := db.QueryRow("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='knowledge_quick_access'").Scan(&cnt); err != nil {
		t.Fatalf("query quick access table: %v", err)
	}
	if cnt != 1 {
		t.Fatal("knowledge_quick_access table missing")
	}

	// 存量 backfill:新建分类与文档后 sort_order 自动生成
	cat, err := CreateKnowledgeCategory("迁移分类", nil, "work")
	if err != nil {
		t.Fatalf("create category: %v", err)
	}
	doc, err := CreateKnowledgeDocument(cat.ID, "迁移文档")
	if err != nil {
		t.Fatalf("create doc: %v", err)
	}
	if doc.Book != "work" {
		t.Errorf("expected doc book work, got %q", doc.Book)
	}
	if doc.SortOrder != 0 {
		t.Errorf("expected first doc sortOrder 0, got %d", doc.SortOrder)
	}
	doc2, err := CreateKnowledgeDocument(cat.ID, "第二篇")
	if err != nil {
		t.Fatalf("create doc2: %v", err)
	}
	if doc2.SortOrder != doc.SortOrder+1 {
		t.Errorf("expected sortOrder %d, got %d", doc.SortOrder+1, doc2.SortOrder)
	}
	if doc2.Book != cat.Book {
		t.Errorf("expected doc book %q, got %q", cat.Book, doc2.Book)
	}
	_ = time.Now // keep time import for later tasks
}

func columnExists(tbl, col string) bool {
	rows, err := db.Query("PRAGMA table_info(" + tbl + ")")
	if err != nil {
		return false
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt interface{}
		if rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk) != nil {
			return false
		}
		if name == col {
			return true
		}
	}
	return false
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeSidebarMigration -v`

Expected: FAIL — `CreateKnowledgeCategory` 参数数量不匹配(编译失败),`columnExists` 找不到新列。

- [ ] **Step 3: 扩展模型与迁移**

在 `data/models.go` 中把 KnowledgeCategory / KnowledgeDocument 替换为:

```go
type KnowledgeCategory struct {
	ID         string  `json:"id"`
	Name       string  `json:"name"`
	ParentID   *string `json:"parentId"` // null = 一级
	Level      int     `json:"level"`    // 1 | 2 | 3
	SortOrder  int     `json:"sortOrder"`
	Book       string  `json:"book"`       // work | study | life
	DeletedAt  *string `json:"deletedAt"`  // 非空=回收站
	ArchivedAt *string `json:"archivedAt"` // 非空=已归档
}

type KnowledgeDocument struct {
	ID         string    `json:"id"`
	CategoryID string    `json:"categoryId"`
	Title      string    `json:"title"`
	Content    string    `json:"content"` // 富文本 HTML
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
	Book       string    `json:"book"`
	SortOrder  int       `json:"sortOrder"`
	DeletedAt  *string   `json:"deletedAt"`
	ArchivedAt *string   `json:"archivedAt"`
}

// QuickAccess 快捷访问项(按账套隔离,仅指向正常文档)
type QuickAccess struct {
	ID        string `json:"id"`
	Book      string `json:"book"`
	DocID     string `json:"docId"`
	DocTitle  string `json:"docTitle"`
	SortOrder int    `json:"sortOrder"`
}

// TrashItem 回收站/归档列表统一项(分类与文档混排)
type TrashItem struct {
	ID         string  `json:"id"`
	Type       string  `json:"type"` // "category" | "doc"
	Name       string  `json:"name"`
	ParentID   *string `json:"parentId"`
	CategoryID string  `json:"categoryId"` // doc 类型才有
	Book       string  `json:"book"`
	DeletedAt  string  `json:"deletedAt"`
	ArchivedAt *string `json:"archivedAt"`
}

// PagedItems 分页列表响应
type PagedItems struct {
	Items    []*TrashItem `json:"items"`
	Total    int          `json:"total"`
	Page     int          `json:"page"`
	PageSize int          `json:"pageSize"`
}

// KnowledgeSummary 底部徽标数据
type KnowledgeSummary struct {
	TrashCount   int `json:"trashCount"`
	ArchiveCount int `json:"archiveCount"`
}
```

在 `data/database.go` 的 `migrate()` 中,把现有 tasks 增量迁移之后追加:

```go
	// 增量迁移:知识模块目录栏重构(账套/回收站/归档/排序/快捷访问)
	for _, cols := range []struct{ tbl, col, ddl string }{
		{"knowledge_categories", "book", "TEXT NOT NULL DEFAULT 'work'"},
		{"knowledge_categories", "deleted_at", "TEXT"},
		{"knowledge_categories", "archived_at", "TEXT"},
		{"knowledge_documents", "book", "TEXT NOT NULL DEFAULT 'work'"},
		{"knowledge_documents", "deleted_at", "TEXT"},
		{"knowledge_documents", "archived_at", "TEXT"},
		{"knowledge_documents", "sort_order", "INTEGER NOT NULL DEFAULT 0"},
	} {
		added, err := ensureColumn(cols.tbl, cols.col, cols.ddl)
		if err != nil {
			return err
		}
		if cols.col == "sort_order" && added {
			// 存量文档按插入顺序生成连续序号(接近创建顺序)
			if _, err := db.Exec("UPDATE knowledge_documents SET sort_order = rowid"); err != nil {
				return fmt.Errorf("backfill sort_order: %w", err)
			}
		}
	}

	if _, err := db.Exec(`
		CREATE TABLE IF NOT EXISTS knowledge_quick_access (
			id TEXT PRIMARY KEY,
			book TEXT NOT NULL,
			doc_id TEXT NOT NULL REFERENCES knowledge_documents(id),
			sort_order INTEGER NOT NULL DEFAULT 0,
			created_at TEXT NOT NULL,
			UNIQUE(book, doc_id)
		)`); err != nil {
		return err
	}
	if _, err := db.Exec(`CREATE INDEX IF NOT EXISTS idx_knowledge_categories_book ON knowledge_categories(book, deleted_at)`); err != nil {
		return err
	}
	if _, err := db.Exec(`CREATE INDEX IF NOT EXISTS idx_knowledge_documents_book ON knowledge_documents(book, deleted_at)`); err != nil {
		return err
	}
	if _, err := db.Exec(`CREATE INDEX IF NOT EXISTS idx_quick_access_book ON knowledge_quick_access(book)`); err != nil {
		return err
	}

	return nil
}
```

注意:删除原文件末尾原有的 `return nil`(上面已包含),并把 `ensureColumn` 签名改为返回 `(bool, error)`:

```go
// ensureColumn 幂等增量迁移:若表缺少指定列则 ALTER TABLE 添加;返回是否本次新增
func ensureColumn(tbl, col, ddl string) (bool, error) {
	rows, err := db.Query("PRAGMA table_info(" + tbl + ")")
	if err != nil {
		return false, fmt.Errorf("ensureColumn pragma %s: %w", tbl, err)
	}
	defer rows.Close()
	for rows.Next() {
		var cid int
		var name, ctype string
		var notnull, pk int
		var dflt sql.NullString
		if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
			return false, fmt.Errorf("ensureColumn scan: %w", err)
		}
		if name == col {
			return false, nil
		}
	}
	_, err = db.Exec("ALTER TABLE " + tbl + " ADD COLUMN " + col + " " + ddl)
	if err != nil {
		return false, fmt.Errorf("ensureColumn alter %s.%s: %w", tbl, col, err)
	}
	return true, nil
}
```

同步把原 tasks 迁移调用改为忽略返回值:

```go
	if _, err := ensureColumn("tasks", "assignee", "TEXT"); err != nil {
		return err
	}
```

- [ ] **Step 4: 跑测试确认通过(允许编译错误提示缺 CreateKnowledgeCategory 新签名,进入 Task 2 补齐)**

Run: `go test ./data/ -run TestKnowledgeSidebarMigration -v`

Expected: 仍 FAIL(编译失败:`CreateKnowledgeCategory` 未定义/参数不匹配)——这是预期中间态,Task 2 完成后转绿。

- [ ] **Step 5: 提交(连同 Task 2 完成后一次提交,见 Task 2 Step 5)**

> 本任务与 Task 2 强耦合(迁移测试依赖新签名),提交合并到 Task 2。

---

# Task 2: 分类 CRUD 支持账套

**Files:**
- Modify: `data/service.go`
- Modify: `server/handlers_knowledge.go`
- Modify: `data/crypto_test.go`
- Modify: `server/handlers_knowledge_test.go`
- Create: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

在 `data/knowledge_sidebar_test.go` 追加:

```go
// TestKnowledgeCategoryBookIsolation 账套隔离:不同账套互不可见
func TestKnowledgeCategoryBookIsolation(t *testing.T) {
	_, err := CreateKnowledgeCategory("工作分类", nil, "work")
	if err != nil {
		t.Fatalf("create work cat: %v", err)
	}
	_, err = CreateKnowledgeCategory("学习分类", nil, "study")
	if err != nil {
		t.Fatalf("create study cat: %v", err)
	}
	work, err := ListKnowledgeCategories("work")
	if err != nil {
		t.Fatalf("list work: %v", err)
	}
	for _, c := range work {
		if c.Book != "work" {
			t.Errorf("cross-book leak: %s in %s", c.Name, c.Book)
		}
	}
	study, _ := ListKnowledgeCategories("study")
	if len(study) != 1 || study[0].Name != "学习分类" {
		t.Errorf("expected study list len 1, got %+v", study)
	}
	// 子分类 book 必须与父一致
	parent, _ := ListKnowledgeCategories("work")
	if _, err := CreateKnowledgeCategory("子分类", &parent[0].ID, "study"); err == nil {
		t.Fatal("expected cross-book child creation to fail")
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeCategoryBookIsolation -v`

Expected: FAIL(编译失败,旧签名不匹配)。

- [ ] **Step 3: 实现**

在 `data/service.go` 中替换 CreateKnowledgeCategory 与 ListKnowledgeCategories:

```go
func CreateKnowledgeCategory(name string, parentID *string, book string) (*KnowledgeCategory, error) {
	if book == "" {
		book = "work"
	}
	if book != "work" && book != "study" && book != "life" {
		return nil, fmt.Errorf("invalid book: %s", book)
	}
	var level int
	if parentID == nil {
		level = 1
	} else {
		var parentLevel int
		var parentBook string
		err := db.QueryRow("SELECT level, book FROM knowledge_categories WHERE id = ?", *parentID).Scan(&parentLevel, &parentBook)
		if err != nil {
			return nil, fmt.Errorf("parent not found: %w", err)
		}
		if parentBook != book {
			return nil, fmt.Errorf("cross-book parent not allowed")
		}
		level = parentLevel + 1
		if level > 3 {
			return nil, fmt.Errorf("max level 3 exceeded")
		}
	}
	cat := &KnowledgeCategory{
		ID: uuid.New().String(), Name: name, ParentID: parentID, Level: level,
		Book: book, SortOrder: 0,
	}
	_, err := db.Exec("INSERT INTO knowledge_categories (id, name, parent_id, level, sort_order, book) VALUES (?, ?, ?, ?, ?, ?)",
		cat.ID, cat.Name, parentID, level, 0, book)
	if err != nil {
		return nil, fmt.Errorf("create category: %w", err)
	}
	return cat, nil
}

func ListKnowledgeCategories(book string) ([]*KnowledgeCategory, error) {
	if book == "" {
		book = "work"
	}
	rows, err := db.Query("SELECT id, name, parent_id, level, sort_order, book, deleted_at, archived_at FROM knowledge_categories WHERE book = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, name ASC", book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]*KnowledgeCategory, 0)
	for rows.Next() {
		c := &KnowledgeCategory{}
		var pid, del, arc *string
		if err := rows.Scan(&c.ID, &c.Name, &pid, &c.Level, &c.SortOrder, &c.Book, &del, &arc); err != nil {
			return nil, err
		}
		c.ParentID, c.DeletedAt, c.ArchivedAt = pid, del, arc
		list = append(list, c)
	}
	return list, nil
}
```

同步更新调用点:

`server/handlers_knowledge.go` 中 createKnowledgeCategory:

```go
func createKnowledgeCategory(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		badRequest(c, "分类名称不能为空")
		return
	}
	if req.Book == "" {
		req.Book = "work"
	}
	cat, err := data.CreateKnowledgeCategory(strings.TrimSpace(req.Name), req.ParentID, req.Book)
	if err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, cat)
}
```

`server/handlers_knowledge.go` 中 listKnowledgeCategories:

```go
func listKnowledgeCategories(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	list, err := data.ListKnowledgeCategories(book)
	if err != nil {
		internal(c, "查询分类失败")
		return
	}
	OK(c, list)
}
```

`data/crypto_test.go` 两处 `CreateKnowledgeCategory("迁移", nil)` 与 `CreateKnowledgeCategory("往返", nil)` 改为 `CreateKnowledgeCategory("迁移", nil, "work")`、`CreateKnowledgeCategory("往返", nil, "work")`。

`server/handlers_knowledge_test.go` 中调用 `CreateKnowledgeCategory` 的测试数据构造若直接调用 data 函数,同样追加 `"work"`;若走 HTTP body,无需改(默认 work)。

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ ./server/ -run 'TestKnowledgeSidebarMigration|TestKnowledgeCategoryBookIsolation' -v`

Expected: PASS(两个测试均绿)。

- [ ] **Step 5: 提交**

```bash
git add data/models.go data/database.go data/service.go data/knowledge_sidebar_test.go server/handlers_knowledge.go data/crypto_test.go server/handlers_knowledge_test.go
git commit -m "feat: 知识分类支持账套隔离与迁移(book 字段、回收站/归档列、快捷访问表)"
```

---

# Task 3: 文档 CRUD 支持账套与手动排序

**Files:**
- Modify: `data/service.go`
- Modify: `server/handlers_knowledge.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeDocumentBookAndSort 文档继承分类账套;sort_order 追加尾部
func TestKnowledgeDocumentBookAndSort(t *testing.T) {
	cat, err := CreateKnowledgeCategory("目录", nil, "life")
	if err != nil {
		t.Fatalf("create cat: %v", err)
	}
	d1, _ := CreateKnowledgeDocument(cat.ID, "甲")
	d2, _ := CreateKnowledgeDocument(cat.ID, "乙")
	if d1.Book != "life" || d2.Book != "life" {
		t.Fatalf("expected book life, got %q / %q", d1.Book, d2.Book)
	}
	if d2.SortOrder != d1.SortOrder+1 {
		t.Errorf("expected sortOrder %d, got %d", d1.SortOrder+1, d2.SortOrder)
	}
	all, err := ListAllKnowledgeDocuments("life")
	if err != nil {
		t.Fatalf("list life docs: %v", err)
	}
	if len(all) != 2 {
		t.Fatalf("expected 2 docs, got %d", len(all))
	}
	work, _ := ListAllKnowledgeDocuments("work")
	if len(work) != 0 {
		t.Errorf("expected 0 work docs, got %d", len(work))
	}
	// 移动到跨账套分类必须失败
	other, _ := CreateKnowledgeCategory("他账", nil, "work")
	if err := UpdateKnowledgeDocument(d1.ID, map[string]interface{}{"categoryId": other.ID}); err == nil {
		t.Fatal("expected cross-book move to fail")
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeDocumentBookAndSort -v`

Expected: FAIL(编译失败:`ListAllKnowledgeDocuments` 参数不匹配)。

- [ ] **Step 3: 实现**

替换 `data/service.go` 中的 CreateKnowledgeDocument / ListKnowledgeDocuments / ListAllKnowledgeDocuments:

```go
func CreateKnowledgeDocument(categoryID, title string) (*KnowledgeDocument, error) {
	var book string
	if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", categoryID).Scan(&book); err != nil {
		return nil, fmt.Errorf("category not found: %w", err)
	}
	var nextOrder int
	if err := db.QueryRow("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM knowledge_documents WHERE category_id = ?", categoryID).Scan(&nextOrder); err != nil {
		return nil, fmt.Errorf("next order: %w", err)
	}
	now := time.Now()
	doc := &KnowledgeDocument{
		ID: uuid.New().String(), CategoryID: categoryID, Title: title,
		Content: "", CreatedAt: now, UpdatedAt: now,
		Book: book, SortOrder: nextOrder,
	}
	_, err := db.Exec("INSERT INTO knowledge_documents (id, category_id, title, content, created_at, updated_at, book, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		doc.ID, doc.CategoryID, doc.Title, doc.Content, doc.CreatedAt.Format(time.RFC3339), doc.UpdatedAt.Format(time.RFC3339), book, nextOrder)
	if err != nil {
		return nil, fmt.Errorf("create doc: %w", err)
	}
	return doc, nil
}

func ListKnowledgeDocuments(categoryID string) ([]*KnowledgeDocument, error) {
	rows, err := db.Query("SELECT id, category_id, title, content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE category_id = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC", categoryID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanKnowledgeDocs(rows)
}

func ListAllKnowledgeDocuments(book string) ([]*KnowledgeDocument, error) {
	if book == "" {
		book = "work"
	}
	// 树形视图只需要元数据,不需要 content(可能很大)。用 '' 占位保持字段结构一致。
	rows, err := db.Query("SELECT id, category_id, title, '' AS content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE book = ? AND deleted_at IS NULL AND archived_at IS NULL ORDER BY sort_order ASC, created_at ASC", book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	return scanKnowledgeDocs(rows)
}
```

更新 `data/service.go` 的 `UpdateKnowledgeDocument`:在 `updates` 循环前对 categoryId 做同账套校验:

```go
	if cid, ok := updates["categoryId"].(string); ok {
		var targetBook, curBook string
		if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", cid).Scan(&targetBook); err != nil {
			return fmt.Errorf("target category not found: %w", err)
		}
		if err := db.QueryRow("SELECT book FROM knowledge_documents WHERE id = ?", id).Scan(&curBook); err != nil {
			return fmt.Errorf("doc not found: %w", err)
		}
		if targetBook != curBook {
			return fmt.Errorf("cross-book move not allowed")
		}
	}
```

更新 `scanKnowledgeDocs`:

```go
func scanKnowledgeDocs(rows *sql.Rows) ([]*KnowledgeDocument, error) {
	list := make([]*KnowledgeDocument, 0)
	for rows.Next() {
		d := &KnowledgeDocument{}
		var ca, ua string
		var del, arc *string
		if err := rows.Scan(&d.ID, &d.CategoryID, &d.Title, &d.Content, &ca, &ua, &d.Book, &d.SortOrder, &del, &arc); err != nil {
			return nil, err
		}
		if plain, err := DecryptContent(d.Content); err == nil {
			d.Content = plain
		}
		d.CreatedAt, _ = time.Parse(time.RFC3339, ca)
		d.UpdatedAt, _ = time.Parse(time.RFC3339, ua)
		d.DeletedAt, d.ArchivedAt = del, arc
		list = append(list, d)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("rows iteration: %w", err)
	}
	return list, nil
}
```

`GetKnowledgeDocument` 的 SQL 同步追加新列:

```go
	rows, err := db.Query("SELECT id, category_id, title, content, created_at, updated_at, book, sort_order, deleted_at, archived_at FROM knowledge_documents WHERE id = ?", id)
```

更新 `server/handlers_knowledge.go` 的 listAllDocuments:

```go
func listAllDocuments(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	list, err := data.ListAllKnowledgeDocuments(book)
	if err != nil {
		internal(c, "查询文档失败")
		return
	}
	OK(c, list)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ ./server/ -run 'TestKnowledgeSidebarMigration|TestKnowledgeCategoryBookIsolation|TestKnowledgeDocumentBookAndSort' -v`

Expected: PASS。随后跑 `go test ./...` 确认无其他编译破坏;若 `data_layer_test.go` / `regression_test.go` 有断言受排序变化影响,按新语义修正断言(默认顺序从 updated_at DESC 改为 sort_order ASC)。

- [ ] **Step 5: 提交**

```bash
git add data/service.go server/handlers_knowledge.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识文档继承账套并支持手动排序(book/sort_order)"
```

---

# Task 4: 排序与移动(拖拽后端支撑)

**Files:**
- Modify: `data/service.go`
- Modify: `server/handlers_knowledge.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeReorderAndMove 同级重排与分类移动(防环/同账套/层级)
func TestKnowledgeReorderAndMove(t *testing.T) {
	a, _ := CreateKnowledgeCategory("甲", nil, "work")
	b, _ := CreateKnowledgeCategory("乙", nil, "work")
	c, _ := CreateKnowledgeCategory("丙", nil, "work")
	if err := ReorderTree("work", "", []string{c.ID, a.ID, b.ID}); err != nil {
		t.Fatalf("reorder: %v", err)
	}
	list, _ := ListKnowledgeCategories("work")
	if list[0].ID != c.ID || list[1].ID != a.ID || list[2].ID != b.ID {
		t.Fatalf("reorder result wrong: %s,%s,%s", list[0].ID, list[1].ID, list[2].ID)
	}
	// 移动到自身/后代必须失败
	if err := MoveKnowledgeCategory(a.ID, &a.ID); err == nil {
		t.Fatal("expected move to self to fail")
	}
	if err := MoveKnowledgeCategory(c.ID, &a.ID); err != nil {
		t.Fatalf("move c under a: %v", err)
	}
	// c 现在是 a 的子级;把 a 移到 c(后代)必须失败
	if err := MoveKnowledgeCategory(a.ID, &c.ID); err == nil {
		t.Fatal("expected move to descendant to fail")
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeReorderAndMove -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

在 `data/service.go` 的 Knowledge 区段新增:

```go
// ReorderTree 按前端提交的同级 id 顺序重写 sort_order(0,1,2...)
func ReorderTree(book, parentID string, ids []string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin reorder: %w", err)
	}
	defer tx.Rollback()
	for i, id := range ids {
		var curBook string
		if err := tx.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", id).Scan(&curBook); err != nil {
			return fmt.Errorf("category %s not found: %w", id, err)
		}
		if curBook != book {
			return fmt.Errorf("cross-book reorder not allowed")
		}
		if _, err := tx.Exec("UPDATE knowledge_categories SET sort_order = ? WHERE id = ?", i, id); err != nil {
			return fmt.Errorf("update order %s: %w", id, err)
		}
	}
	return tx.Commit()
}

// MoveKnowledgeCategory 移动分类到新父级(空=根级);校验同账套、防环、层级
func MoveKnowledgeCategory(id string, newParentID *string) error {
	var curBook string
	if err := db.QueryRow("SELECT book FROM knowledge_categories WHERE id = ?", id).Scan(&curBook); err != nil {
		return fmt.Errorf("category not found: %w", err)
	}
	var newLevel int
	if newParentID == nil {
		newLevel = 1
	} else {
		var pb string
		var pl int
		if err := db.QueryRow("SELECT book, level FROM knowledge_categories WHERE id = ?", *newParentID).Scan(&pb, &pl); err != nil {
			return fmt.Errorf("parent not found: %w", err)
		}
		if pb != curBook {
			return fmt.Errorf("cross-book move not allowed")
		}
		if *newParentID == id {
			return fmt.Errorf("cannot move to self")
		}
		desc, err := collectDescendantCategoryIDs(nil, id)
		if err != nil {
			return err
		}
		for _, d := range desc {
			if d == *newParentID {
				return fmt.Errorf("cannot move to descendant")
			}
		}
		newLevel = pl + 1
		if newLevel > 3 {
			return fmt.Errorf("max level 3 exceeded")
		}
	}
	oldLevel, err := func() (int, error) {
		var l int
		if err := db.QueryRow("SELECT level FROM knowledge_categories WHERE id = ?", id).Scan(&l); err != nil {
			return 0, err
		}
		return l, nil
	}()
	if err != nil {
		return err
	}
	delta := newLevel - oldLevel
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin move: %w", err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE knowledge_categories SET parent_id = ?, level = ? WHERE id = ?", newParentID, newLevel, id); err != nil {
		return fmt.Errorf("move category: %w", err)
	}
	if delta != 0 {
		if _, err := tx.Exec("UPDATE knowledge_categories SET level = level + ? WHERE id IN (SELECT id FROM (WITH RECURSIVE subtree(id) AS (SELECT ? UNION ALL SELECT kc.id FROM knowledge_categories kc JOIN subtree s ON kc.parent_id = s.id) SELECT id FROM subtree))", delta, id); err != nil {
			return fmt.Errorf("adjust subtree level: %w", err)
		}
	}
	return tx.Commit()
}
```

注意:`collectDescendantCategoryIDs` 现有签名接收 `*sql.Tx`,需扩展为可空事务(在 `MoveKnowledgeCategory` 中传 `nil` 使用全局 db)。将原函数改为:

```go
func collectDescendantCategoryIDs(tx *sql.Tx, parentID string) ([]string, error) {
	q := func(query string, args ...interface{}) (*sql.Rows, error) {
		if tx != nil {
			return tx.Query(query, args...)
		}
		return db.Query(query, args...)
	}
	rows, err := q("SELECT id FROM knowledge_categories WHERE parent_id = ?", parentID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	var subIDs []string
	for rows.Next() {
		var subID string
		if err = rows.Scan(&subID); err != nil {
			return nil, err
		}
		subIDs = append(subIDs, subID)
	}
	if err = rows.Err(); err != nil {
		return nil, err
	}
	for _, subID := range subIDs {
		ids = append(ids, subID)
		grandchildren, err := collectDescendantCategoryIDs(tx, subID)
		if err != nil {
			return nil, err
		}
		ids = append(ids, grandchildren...)
	}
	return ids, nil
}
```

同时把 `ReorderTree` 之外还需要的文档排序能力补上:文档拖拽排序也复用 ReorderTree?文档没有 level,单独实现 `ReorderDocuments(categoryID string, ids []string)`:

```go
// ReorderDocuments 按同级文档 id 顺序重写 sort_order
func ReorderDocuments(categoryID string, ids []string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin doc reorder: %w", err)
	}
	defer tx.Rollback()
	for i, id := range ids {
		var curCat string
		if err := tx.QueryRow("SELECT category_id FROM knowledge_documents WHERE id = ?", id).Scan(&curCat); err != nil {
			return fmt.Errorf("doc %s not found: %w", id, err)
		}
		if curCat != categoryID {
			return fmt.Errorf("doc not in target category")
		}
		if _, err := tx.Exec("UPDATE knowledge_documents SET sort_order = ? WHERE id = ?", i, id); err != nil {
			return fmt.Errorf("update doc order %s: %w", id, err)
		}
	}
	return tx.Commit()
}
```

在 `server/handlers_knowledge.go` 新增 handler 与路由:

```go
type reorderReq struct {
	Book     string   `json:"book"`
	ParentID string   `json:"parentId"`
	CategoryID string `json:"categoryId"`
	IDs      []string `json:"ids"`
}

func reorderTree(c *gin.Context) {
	var req reorderReq
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 {
		badRequest(c, "请求格式错误")
		return
	}
	if req.CategoryID != "" {
		if err := data.ReorderDocuments(req.CategoryID, req.IDs); err != nil {
			badRequest(c, err.Error())
			return
		}
	} else {
		if err := data.ReorderTree(req.Book, req.ParentID, req.IDs); err != nil {
			badRequest(c, err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}
```

`updateKnowledgeCategory` 增加 parentId 移动分支:

```go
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
	if req.ParentID != nil {
		if err := data.MoveKnowledgeCategory(id, req.ParentID); err != nil {
			badRequest(c, err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}
```

路由注册追加:

```go
	r.PATCH("/knowledge/tree/order", reorderTree)
```

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ ./server/ -run 'TestKnowledgeReorderAndMove' -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go server/handlers_knowledge.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识目录/文档拖拽排序与分类移动接口"
```

---

# Task 5: 回收站(软删除与恢复)

**Files:**
- Modify: `data/service.go`
- Modify: `server/handlers_knowledge.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeTrashFlow 移入回收站 → 正常列表不可见 → 恢复
func TestKnowledgeTrashFlow(t *testing.T) {
	cat, _ := CreateKnowledgeCategory("待删", nil, "work")
	sub, _ := CreateKnowledgeCategory("子目录", &cat.ID, "work")
	d1, _ := CreateKnowledgeDocument(sub.ID, "文档A")
	_ = AddQuickAccess("work", d1.ID)

	if err := SoftDeleteKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("soft delete cat: %v", err)
	}
	list, _ := ListKnowledgeCategories("work")
	for _, c := range list {
		if c.ID == cat.ID || c.ID == sub.ID {
			t.Fatal("soft-deleted category still visible")
		}
	}
	docs, _ := ListAllKnowledgeDocuments("work")
	if len(docs) != 0 {
		t.Fatalf("expected no visible docs, got %d", len(docs))
	}
	// 快捷引用应被清理
	qa, _ := ListQuickAccess("work")
	if len(qa) != 0 {
		t.Fatalf("expected quick access cleaned, got %d", len(qa))
	}
	// 回收站分页可见
	page, err := ListTrashItems("work", 1, 20, "")
	if err != nil {
		t.Fatalf("list trash: %v", err)
	}
	if page.Total != 3 {
		t.Fatalf("expected 3 trash items, got %d", page.Total)
	}
	// 恢复分类(级联恢复子树)
	if err := RestoreKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("restore cat: %v", err)
	}
	docs, _ = ListAllKnowledgeDocuments("work")
	if len(docs) != 1 {
		t.Fatalf("expected 1 doc after restore, got %d", len(docs))
	}
}
```

> 本测试依赖 Task 8 的 ListTrashItems 与 Task 9 的快捷访问;若按顺序执行,可先只验证软删与恢复,ListTrashItems/QuickAccess 断言在对应任务完成后补跑。为保持单一提交节奏,本任务先实现软删/恢复并跑通过,ListTrashItems 断言留到 Task 8 前临时注释;Task 8 完成后再取消注释全量跑。

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeTrashFlow -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

把 `data/service.go` 中现有 `DeleteKnowledgeCategory` 与 `DeleteKnowledgeDocument` 替换为软删除实现,并新增恢复函数:

```go
// SoftDeleteKnowledgeCategory 移入回收站(级联子树);同步清理快捷引用
func SoftDeleteKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	now := time.Now().Format(time.RFC3339)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET deleted_at = ?, archived_at = NULL WHERE id = ?", now, cid); err != nil {
			return fmt.Errorf("soft delete category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = ?, archived_at = NULL WHERE category_id = ?", now, cid); err != nil {
			return fmt.Errorf("soft delete docs of %s: %w", cid, err)
		}
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id IN (SELECT id FROM knowledge_documents WHERE category_id IN (SELECT id FROM (WITH RECURSIVE subtree(id) AS (SELECT ? UNION ALL SELECT kc.id FROM knowledge_categories kc JOIN subtree s ON kc.parent_id = s.id) SELECT id FROM subtree)))", id); err != nil {
		return fmt.Errorf("clean quick access: %w", err)
	}
	return tx.Commit()
}

// RestoreKnowledgeCategory 从回收站恢复(级联子树)
func RestoreKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin restore: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET deleted_at = NULL WHERE id = ?", cid); err != nil {
			return fmt.Errorf("restore category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = NULL WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("restore docs of %s: %w", cid, err)
		}
	}
	return tx.Commit()
}

// SoftDeleteKnowledgeDocument 移入回收站;同步清理快捷引用
func SoftDeleteKnowledgeDocument(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	now := time.Now().Format(time.RFC3339)
	if _, err = tx.Exec("UPDATE knowledge_documents SET deleted_at = ?, archived_at = NULL WHERE id = ?", now, id); err != nil {
		return fmt.Errorf("soft delete doc: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id); err != nil {
		return fmt.Errorf("clean quick access: %w", err)
	}
	return tx.Commit()
}

// RestoreKnowledgeDocument 从回收站恢复单个文档
func RestoreKnowledgeDocument(id string) error {
	_, err := db.Exec("UPDATE knowledge_documents SET deleted_at = NULL WHERE id = ?", id)
	return err
}
```

保留旧函数名作为软删除别名,避免破坏现有调用:

```go
// DeleteKnowledgeCategory 移入回收站(软删除,兼容旧调用)
func DeleteKnowledgeCategory(id string) error { return SoftDeleteKnowledgeCategory(id) }

// DeleteKnowledgeDocument 移入回收站(软删除,兼容旧调用)
func DeleteKnowledgeDocument(id string) error { return SoftDeleteKnowledgeDocument(id) }
```

在 `server/handlers_knowledge.go` 的 deleteKnowledgeCategory / deleteKnowledgeDocument handler 无需改动(仍调用旧名,语义已变软删除)。

- [ ] **Step 4: 跑测试确认通过(临时注释 ListTrashItems/QuickAccess 相关断言)**

Run: `go test ./data/ -run TestKnowledgeTrashFlow -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识删除改为移入回收站,支持级联软删与恢复"
```

---

# Task 6: 归档与取消归档

**Files:**
- Modify: `data/service.go`
- Modify: `server/handlers_knowledge.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeArchiveFlow 归档级联;归档与回收站互斥
func TestKnowledgeArchiveFlow(t *testing.T) {
	cat, _ := CreateKnowledgeCategory("归档组", nil, "work")
	d1, _ := CreateKnowledgeDocument(cat.ID, "归档文")
	if err := ArchiveKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("archive cat: %v", err)
	}
	list, _ := ListKnowledgeCategories("work")
	if len(list) != 0 {
		t.Fatal("archived category still visible")
	}
	docs, _ := ListAllKnowledgeDocuments("work")
	if len(docs) != 0 {
		t.Fatal("archived doc still visible")
	}
	page, err := ListArchiveItems("work", 1, 20, "")
	if err != nil {
		t.Fatalf("list archive: %v", err)
	}
	if page.Total != 2 {
		t.Fatalf("expected 2 archive items, got %d", page.Total)
	}
	// 归档态文档再删除 → 进入回收站并取消归档
	if err := SoftDeleteKnowledgeDocument(d1.ID); err != nil {
		t.Fatalf("soft delete archived doc: %v", err)
	}
	arc, _ := ListArchiveItems("work", 1, 20, "")
	if arc.Total != 1 {
		t.Fatalf("expected 1 archive item after doc moved to trash, got %d", arc.Total)
	}
	trash, _ := ListTrashItems("work", 1, 20, "")
	if trash.Total != 1 {
		t.Fatalf("expected 1 trash item, got %d", trash.Total)
	}
	// 取消归档
	if err := UnarchiveKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("unarchive: %v", err)
	}
	docs, _ = ListAllKnowledgeDocuments("work")
	if len(docs) != 1 {
		t.Fatalf("expected 1 doc after unarchive, got %d", len(docs))
	}
}
```

> ListTrashItems/ListArchiveItems 依赖 Task 8;本任务先实现归档逻辑,列表断言临时注释,Task 8 后补跑。

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeArchiveFlow -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

在 `data/service.go` 新增:

```go
// ArchiveKnowledgeCategory 归档分类(级联子树);归档态与回收站互斥
func ArchiveKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin archive: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return err
	}
	allIDs = append([]string{id}, allIDs...)
	now := time.Now().Format(time.RFC3339)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET archived_at = ?, deleted_at = NULL WHERE id = ?", now, cid); err != nil {
			return fmt.Errorf("archive category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET archived_at = ?, deleted_at = NULL WHERE category_id = ?", now, cid); err != nil {
			return fmt.Errorf("archive docs of %s: %w", cid, err)
		}
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id IN (SELECT id FROM knowledge_documents WHERE category_id IN (SELECT id FROM (WITH RECURSIVE subtree(id) AS (SELECT ? UNION ALL SELECT kc.id FROM knowledge_categories kc JOIN subtree s ON kc.parent_id = s.id) SELECT id FROM subtree)))", id); err != nil {
		return fmt.Errorf("clean quick access: %w", err)
	}
	return tx.Commit()
}

// UnarchiveKnowledgeCategory 取消归档(级联子树)
func UnarchiveKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin unarchive: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return err
	}
	allIDs = append([]string{id}, allIDs...)
	for _, cid := range allIDs {
		if _, err = tx.Exec("UPDATE knowledge_categories SET archived_at = NULL WHERE id = ?", cid); err != nil {
			return fmt.Errorf("unarchive category %s: %w", cid, err)
		}
		if _, err = tx.Exec("UPDATE knowledge_documents SET archived_at = NULL WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("unarchive docs of %s: %w", cid, err)
		}
	}
	return tx.Commit()
}

// ArchiveKnowledgeDocument 归档单个文档
func ArchiveKnowledgeDocument(id string) error {
	_, err := db.Exec("UPDATE knowledge_documents SET archived_at = ?, deleted_at = NULL WHERE id = ?", time.Now().Format(time.RFC3339), id)
	if err != nil {
		return err
	}
	_, err = db.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id)
	return err
}

// UnarchiveKnowledgeDocument 取消归档单个文档
func UnarchiveKnowledgeDocument(id string) error {
	_, err := db.Exec("UPDATE knowledge_documents SET archived_at = NULL WHERE id = ?", id)
	return err
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ -run TestKnowledgeArchiveFlow -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识归档/取消归档(级联子树,与回收站互斥)"
```

---

# Task 7: 彻底删除与清空回收站

**Files:**
- Modify: `data/service.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgePurgeFlow 彻底删除物理清除;清空回收站仅清当前账套
func TestKnowledgePurgeFlow(t *testing.T) {
	cat, _ := CreateKnowledgeCategory("物理删", nil, "work")
	d1, _ := CreateKnowledgeDocument(cat.ID, "物理文")
	if err := SoftDeleteKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("soft delete: %v", err)
	}
	if err := PurgeKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("purge cat: %v", err)
	}
	if _, err := GetKnowledgeDocument(d1.ID); err == nil {
		t.Fatal("expected doc gone after purge")
	}
	// 清空回收站:另一个账套不受影响
	other, _ := CreateKnowledgeCategory("他账待删", nil, "life")
	if err := SoftDeleteKnowledgeCategory(other.ID); err != nil {
		t.Fatalf("soft delete other: %v", err)
	}
	if err := EmptyTrash("work"); err != nil {
		t.Fatalf("empty work trash: %v", err)
	}
	lifeTrash, _ := ListTrashItems("life", 1, 20, "")
	if lifeTrash.Total != 1 {
		t.Fatalf("expected life trash 1, got %d", lifeTrash.Total)
	}
}
```

> 同样依赖 Task 8 的 ListTrashItems;可先注释最后两段断言,Task 8 后补跑。

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgePurgeFlow -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

在 `data/service.go` 新增(复用原物理删除逻辑):

```go
// PurgeKnowledgeCategory 彻底删除分类(物理,级联子树,清理 backlinks/快照/快捷引用)
func PurgeKnowledgeCategory(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	allIDs, err := collectDescendantCategoryIDs(tx, id)
	if err != nil {
		return fmt.Errorf("collect descendants: %w", err)
	}
	allIDs = append([]string{id}, allIDs...)
	var docIDs []string
	for _, cid := range allIDs {
		// 事务内先收集文档 id,提交后再清理检索快照(提交后查询会查不到已删文档)
		rows, err := tx.Query("SELECT id FROM knowledge_documents WHERE category_id = ?", cid)
		if err != nil {
			return fmt.Errorf("collect docs for %s: %w", cid, err)
		}
		for rows.Next() {
			var did string
			if rows.Scan(&did) == nil {
				docIDs = append(docIDs, did)
			}
		}
		rows.Close()
		if _, err = tx.Exec("DELETE FROM backlinks WHERE source_doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?) OR target_doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?)", cid, cid); err != nil {
			return fmt.Errorf("delete backlinks for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id IN (SELECT id FROM knowledge_documents WHERE category_id = ?)", cid); err != nil {
			return fmt.Errorf("delete quick access for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_documents WHERE category_id = ?", cid); err != nil {
			return fmt.Errorf("delete docs for %s: %w", cid, err)
		}
		if _, err = tx.Exec("DELETE FROM knowledge_categories WHERE id = ?", cid); err != nil {
			return fmt.Errorf("delete category %s: %w", cid, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit purge: %w", err)
	}
	for _, did := range docIDs {
		_ = DeleteSnapshot("knowledge", did)
	}
	return nil
}

// PurgeKnowledgeDocument 彻底删除单个文档
func PurgeKnowledgeDocument(id string) error {
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("begin tx: %w", err)
	}
	defer tx.Rollback()
	if _, err = tx.Exec("DELETE FROM backlinks WHERE source_doc_id = ? OR target_doc_id = ?", id, id); err != nil {
		return fmt.Errorf("delete backlinks: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_quick_access WHERE doc_id = ?", id); err != nil {
		return fmt.Errorf("delete quick access: %w", err)
	}
	if _, err = tx.Exec("DELETE FROM knowledge_documents WHERE id = ?", id); err != nil {
		return fmt.Errorf("delete doc: %w", err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit purge doc: %w", err)
	}
	_ = DeleteSnapshot("knowledge", id)
	return nil
}

// EmptyTrash 清空指定账套回收站(物理删除全部软删节点)
func EmptyTrash(book string) error {
	rows, err := db.Query("SELECT id, 'category' FROM knowledge_categories WHERE book = ? AND deleted_at IS NOT NULL UNION ALL SELECT id, 'doc' FROM knowledge_documents WHERE book = ? AND deleted_at IS NOT NULL", book, book)
	if err != nil {
		return fmt.Errorf("list trash ids: %w", err)
	}
	defer rows.Close()
	var ids []string
	var kinds []string
	for rows.Next() {
		var id, kind string
		if err := rows.Scan(&id, &kind); err != nil {
			return err
		}
		ids = append(ids, id)
		kinds = append(kinds, kind)
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for i, id := range ids {
		if kinds[i] == "category" {
			if err := PurgeKnowledgeCategory(id); err != nil {
				return err
			}
		} else {
			if err := PurgeKnowledgeDocument(id); err != nil {
				return err
			}
		}
	}
	return nil
}
```

> 注意:EmptyTrash 先收集后清理,避免集合内父子重复删除报错;若子分类先被父分类级联删除,后续单独 Purge 会因不存在而跳过(`PurgeKnowledgeCategory` 内 `collectDescendantCategoryIDs` 对已删节点返回空,不报错)。

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ -run TestKnowledgePurgeFlow -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识彻底删除与清空回收站(按账套隔离)"
```

---

# Task 8: 回收站/归档分页列表与数量汇总

**Files:**
- Modify: `data/service.go`
- Modify: `data/knowledge_sidebar_test.go`(取消 Task 5-7 中临时注释的断言并补跑)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeTrashPaging 分页与关键字过滤;summary 计数
func TestKnowledgeTrashPaging(t *testing.T) {
	cat, _ := CreateKnowledgeCategory("分页组", nil, "work")
	for i := 0; i < 25; i++ {
		_, _ = CreateKnowledgeDocument(cat.ID, "文档")
	}
	if err := SoftDeleteKnowledgeCategory(cat.ID); err != nil {
		t.Fatalf("soft delete: %v", err)
	}
	page1, _ := ListTrashItems("work", 1, 20, "")
	if len(page1.Items) != 20 || page1.Total != 26 {
		t.Fatalf("expected 20/26, got %d/%d", len(page1.Items), page1.Total)
	}
	page2, _ := ListTrashItems("work", 2, 20, "")
	if len(page2.Items) != 6 {
		t.Fatalf("expected 6 on page2, got %d", len(page2.Items))
	}
	kw, _ := ListTrashItems("work", 1, 20, "分页组")
	if kw.Total != 1 || kw.Items[0].Type != "category" {
		t.Fatalf("keyword filter wrong: %+v", kw)
	}
	sum, err := KnowledgeSummary("work")
	if err != nil {
		t.Fatalf("summary: %v", err)
	}
	if sum.TrashCount != 26 {
		t.Fatalf("expected trash count 26, got %d", sum.TrashCount)
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeTrashPaging -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

在 `data/service.go` 新增:

```go
// ListTrashItems 回收站分页列表(分类+文档混排,名称模糊搜索)
func ListTrashItems(book string, page, pageSize int, keyword string) (*PagedItems, error) {
	return listBinItems(book, page, pageSize, keyword, true)
}

// ListArchiveItems 已归档分页列表
func ListArchiveItems(book string, page, pageSize int, keyword string) (*PagedItems, error) {
	return listBinItems(book, page, pageSize, keyword, false)
}

func listBinItems(book string, page, pageSize int, keyword string, trash bool) (*PagedItems, error) {
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	stateCol := "archived_at"
	if trash {
		stateCol = "deleted_at"
	}
	where := "book = ? AND " + stateCol + " IS NOT NULL"
	args := []interface{}{book}
	if keyword != "" {
		where += " AND name LIKE ?"
		args = append(args, "%"+keyword+"%")
	}
	countSQL := `
		SELECT COUNT(*) FROM (
			SELECT id FROM knowledge_categories WHERE ` + where + `
			UNION ALL
			SELECT id FROM knowledge_documents WHERE ` + where + `
		)`
	var total int
	if err := db.QueryRow(countSQL, args...).Scan(&total); err != nil {
		return nil, fmt.Errorf("count items: %w", err)
	}
	listSQL := `
		SELECT id, 'category' AS type, name, parent_id, '' AS category_id, book, COALESCE(deleted_at,'') AS deleted_at, archived_at FROM knowledge_categories WHERE ` + where + `
		UNION ALL
		SELECT id, 'doc' AS type, title, NULL, category_id, book, COALESCE(deleted_at,'') AS deleted_at, archived_at FROM knowledge_documents WHERE ` + where + `
		ORDER BY deleted_at DESC
		LIMIT ? OFFSET ?`
	args = append(args, pageSize, (page-1)*pageSize)
	rows, err := db.Query(listSQL, args...)
	if err != nil {
		return nil, fmt.Errorf("list items: %w", err)
	}
	defer rows.Close()
	items := make([]*TrashItem, 0)
	for rows.Next() {
		it := &TrashItem{}
		var pid, cid *string
		var arc *string
		if err := rows.Scan(&it.ID, &it.Type, &it.Name, &pid, &cid, &it.Book, &it.DeletedAt, &arc); err != nil {
			return nil, err
		}
		it.ParentID, it.CategoryID, it.ArchivedAt = pid, stringFromPtr(cid), arc
		items = append(items, it)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &PagedItems{Items: items, Total: total, Page: page, PageSize: pageSize}, nil
}

func stringFromPtr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

// KnowledgeSummary 回收站/归档数量(底部徽标)
func KnowledgeSummary(book string) (*KnowledgeSummary, error) {
	s := &KnowledgeSummary{}
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = ? AND deleted_at IS NOT NULL", book).Scan(&s.TrashCount); err != nil {
		return nil, err
	}
	var cats, docs int
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_documents WHERE book = ? AND deleted_at IS NOT NULL", book).Scan(&docs); err != nil {
		return nil, err
	}
	s.TrashCount += docs
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = ? AND archived_at IS NOT NULL", book).Scan(&cats); err != nil {
		return nil, err
	}
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_documents WHERE book = ? AND archived_at IS NOT NULL", book).Scan(&docs); err != nil {
		return nil, err
	}
	s.ArchiveCount = cats + docs
	return s, nil
}
```

注意:`listBinItems` 中 `LIKE` 的 keyword 含 `%`/`_` 时按字面匹配处理(可接受);`ORDER BY deleted_at DESC` 对归档视图同样按状态时间倒序,展示语义合理。

- [ ] **Step 4: 取消 Task 5-7 测试中的临时注释,跑全量知识测试**

Run: `go test ./data/ -run 'TestKnowledgeTrashFlow|TestKnowledgeArchiveFlow|TestKnowledgePurgeFlow|TestKnowledgeTrashPaging' -v`

Expected: 全部 PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go data/knowledge_sidebar_test.go
git commit -m "feat: 回收站/已归档分页列表与数量汇总"
```

---

# Task 9: 快捷访问 CRUD 与引用清理

**Files:**
- Modify: `data/service.go`
- Modify: `data/knowledge_sidebar_test.go`(追加)

- [ ] **Step 1: 追加失败测试**

```go
// TestKnowledgeQuickAccess 快捷访问增删、账套隔离、重复添加幂等
func TestKnowledgeQuickAccess(t *testing.T) {
	cat, _ := CreateKnowledgeCategory("快访", nil, "work")
	d1, _ := CreateKnowledgeDocument(cat.ID, "常看文档")
	d2, _ := CreateKnowledgeDocument(cat.ID, "偶尔文档")
	if err := AddQuickAccess("work", d1.ID); err != nil {
		t.Fatalf("add: %v", err)
	}
	if err := AddQuickAccess("work", d1.ID); err != nil {
		t.Fatalf("add dup should be idempotent: %v", err)
	}
	if err := AddQuickAccess("life", d1.ID); err == nil {
		t.Fatal("expected cross-book quick access to fail")
	}
	if err := AddQuickAccess("work", cat.ID); err == nil {
		t.Fatal("expected category quick access to fail")
	}
	qa, _ := ListQuickAccess("work")
	if len(qa) != 1 || qa[0].DocID != d1.ID || qa[0].DocTitle != "常看文档" {
		t.Fatalf("quick access wrong: %+v", qa)
	}
	_ = d2
	if err := RemoveQuickAccess("work", d1.ID); err != nil {
		t.Fatalf("remove: %v", err)
	}
	qa, _ = ListQuickAccess("work")
	if len(qa) != 0 {
		t.Fatalf("expected empty after remove, got %d", len(qa))
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./data/ -run TestKnowledgeQuickAccess -v`

Expected: FAIL(函数未定义)。

- [ ] **Step 3: 实现**

在 `data/service.go` 新增:

```go
// AddQuickAccess 添加快捷访问(仅正常状态文档,同账套,幂等)
func AddQuickAccess(book, docID string) error {
	var dBook, dTitle string
	var del, arc *string
	if err := db.QueryRow("SELECT book, title, deleted_at, archived_at FROM knowledge_documents WHERE id = ?", docID).Scan(&dBook, &dTitle, &del, &arc); err != nil {
		return fmt.Errorf("doc not found: %w", err)
	}
	if dBook != book {
		return fmt.Errorf("cross-book quick access not allowed")
	}
	if del != nil || arc != nil {
		return fmt.Errorf("doc is in trash or archive")
	}
	_, err := db.Exec(
		`INSERT INTO knowledge_quick_access (id, book, doc_id, sort_order, created_at)
		 VALUES (?, ?, ?, COALESCE((SELECT MAX(sort_order) FROM knowledge_quick_access WHERE book = ?), -1) + 1, ?)
		 ON CONFLICT(book, doc_id) DO NOTHING`,
		uuid.New().String(), book, docID, book, time.Now().Format(time.RFC3339))
	return err
}

// RemoveQuickAccess 移除快捷访问
func RemoveQuickAccess(book, docID string) error {
	_, err := db.Exec("DELETE FROM knowledge_quick_access WHERE book = ? AND doc_id = ?", book, docID)
	return err
}

// ListQuickAccess 快捷访问列表(含文档标题,按添加顺序)
func ListQuickAccess(book string) ([]*QuickAccess, error) {
	rows, err := db.Query(`
		SELECT qa.id, qa.book, qa.doc_id, d.title, qa.sort_order
		FROM knowledge_quick_access qa
		JOIN knowledge_documents d ON d.id = qa.doc_id
		WHERE qa.book = ? AND d.deleted_at IS NULL AND d.archived_at IS NULL
		ORDER BY qa.sort_order ASC, qa.created_at ASC`, book)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]*QuickAccess, 0)
	for rows.Next() {
		q := &QuickAccess{}
		if err := rows.Scan(&q.ID, &q.Book, &q.DocID, &q.DocTitle, &q.SortOrder); err != nil {
			return nil, err
		}
		list = append(list, q)
	}
	return list, rows.Err()
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./data/ -run TestKnowledgeQuickAccess -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add data/service.go data/knowledge_sidebar_test.go
git commit -m "feat: 知识快捷访问持久化(账套隔离、幂等、状态校验)"
```

---

# Task 10: Handler 扩展 — 回收站/归档/汇总/快捷访问路由

**Files:**
- Modify: `server/handlers_knowledge.go`
- Create: `server/handlers_knowledge_sidebar_test.go`

- [ ] **Step 1: 写 API 冒烟失败测试**

在 `server/handlers_knowledge_sidebar_test.go` 新建:

```go
package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestKnowledgeSidebarAPI(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()
	// 创建分类与文档
	body := bytes.NewBufferString(`{"name":"接口分类","book":"work"}`)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/categories", body))
	if w.Code != http.StatusOK {
		t.Fatalf("create category: %d %s", w.Code, w.Body.String())
	}
	var cat struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &cat)

	body = bytes.NewBufferString(`{"categoryId":"` + cat.Data.ID + `","title":"接口文档"}`)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/documents", body))
	if w.Code != http.StatusOK {
		t.Fatalf("create doc: %d %s", w.Code, w.Body.String())
	}
	var doc struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	_ = json.Unmarshal(w.Body.Bytes(), &doc)

	// 快捷访问
	body = bytes.NewBufferString(`{"docId":"` + doc.Data.ID + `"}`)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/quick-access?book=work", body))
	if w.Code != http.StatusOK {
		t.Fatalf("add quick: %d %s", w.Code, w.Body.String())
	}

	// 归档 → summary → 回收站 → 恢复 → 彻底删除
	body = bytes.NewBufferString(`{"ids":["` + cat.Data.ID + `"],"archived":true}`)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/items/archive?book=work", body))
	if w.Code != http.StatusOK {
		t.Fatalf("archive: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/summary?book=work", nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"archiveCount":2`)) {
		t.Fatalf("summary: %d %s", w.Code, w.Body.String())
	}
	// 取消归档
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/items/archive?book=work", bytes.NewBufferString(`{"ids":["`+cat.Data.ID+`"],"archived":false}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("unarchive: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/knowledge/categories/"+cat.Data.ID, nil))
	if w.Code != http.StatusOK {
		t.Fatalf("soft delete: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/trash?book=work&page=1&pageSize=20", nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"total":2`)) {
		t.Fatalf("trash list: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/trash/restore", bytes.NewBufferString(`{"ids":["`+cat.Data.ID+`"]}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("restore: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/knowledge/trash/items", bytes.NewBufferString(`{"ids":["`+cat.Data.ID+`"]}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("purge: %d %s", w.Code, w.Body.String())
	}
}
```

- [ ] **Step 2: 跑测试确认失败**

Run: `go test ./server/ -run TestKnowledgeSidebarAPI -v`

Expected: FAIL(404 或 编译失败,路由未注册)。

- [ ] **Step 3: 实现 handler 与路由**

在 `server/handlers_knowledge.go` 的 `knowledgeReq` 增加字段:

```go
type knowledgeReq struct {
	Name       string                 `json:"name"`
	ParentID   *string                `json:"parentId"`
	SortOrder  int                    `json:"sortOrder"`
	CategoryID string                 `json:"categoryId"`
	Title      string                 `json:"title"`
	Updates    map[string]interface{} `json:"updates"`
	SourceID   string                 `json:"sourceId"`
	TargetID   string                 `json:"targetId"`
	Context    string                 `json:"context"`
	Book       string                 `json:"book"`
	DocID      string                 `json:"docId"`
	IDs        []string               `json:"ids"`
	Archived   *bool                  `json:"archived"`
	Page       int                    `json:"page"`
	PageSize   int                    `json:"pageSize"`
	Keyword    string                 `json:"keyword"`
}
```

新增 handler:

```go
func archiveItems(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 || req.Archived == nil {
		badRequest(c, "请求格式错误")
		return
	}
	for _, id := range req.IDs {
		var err error
		if data.IsKnowledgeCategory(id) {
			if *req.Archived {
				err = data.ArchiveKnowledgeCategory(id)
			} else {
				err = data.UnarchiveKnowledgeCategory(id)
			}
		} else {
			if *req.Archived {
				err = data.ArchiveKnowledgeDocument(id)
			} else {
				err = data.UnarchiveKnowledgeDocument(id)
			}
		}
		if err != nil {
			badRequest(c, "归档操作失败: "+err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}
```

> 说明:通过 `IsKnowledgeCategory` 按类型分派,避免文档函数对分类 id 静默影响 0 行。`IsKnowledgeCategory` 在 `data/service.go` 追加:

```go
// IsKnowledgeCategory 判断 id 是否为分类节点
func IsKnowledgeCategory(id string) bool {
	var n int
	if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE id = ?", id).Scan(&n); err != nil {
		return false
	}
	return n > 0
}
```

```go
func trashRestore(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 {
		badRequest(c, "请求格式错误")
		return
	}
	for _, id := range req.IDs {
		var err error
		if data.IsKnowledgeCategory(id) {
			err = data.RestoreKnowledgeCategory(id)
		} else {
			err = data.RestoreKnowledgeDocument(id)
		}
		if err != nil {
			badRequest(c, "恢复失败: "+err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func trashPurge(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || len(req.IDs) == 0 {
		badRequest(c, "请求格式错误")
		return
	}
	for _, id := range req.IDs {
		var err error
		if data.IsKnowledgeCategory(id) {
			err = data.PurgeKnowledgeCategory(id)
		} else {
			err = data.PurgeKnowledgeDocument(id)
		}
		if err != nil {
			badRequest(c, "彻底删除失败: "+err.Error())
			return
		}
	}
	OK(c, gin.H{"ok": true})
}

func trashEmpty(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	if err := data.EmptyTrash(book); err != nil {
		internal(c, "清空回收站失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func listTrash(c *gin.Context) {
	listBin(c, true)
}

func listArchive(c *gin.Context) {
	listBin(c, false)
}

func listBin(c *gin.Context, trash bool) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	page := parseInt(c.Query("page"), 1)
	pageSize := parseInt(c.Query("pageSize"), 20)
	keyword := c.Query("keyword")
	var items *data.PagedItems
	var err error
	if trash {
		items, err = data.ListTrashItems(book, page, pageSize, keyword)
	} else {
		items, err = data.ListArchiveItems(book, page, pageSize, keyword)
	}
	if err != nil {
		internal(c, "查询失败")
		return
	}
	OK(c, items)
}

func knowledgeSummary(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	sum, err := data.KnowledgeSummary(book)
	if err != nil {
		internal(c, "查询统计失败")
		return
	}
	OK(c, sum)
}

func listQuickAccess(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	list, err := data.ListQuickAccess(book)
	if err != nil {
		internal(c, "查询快捷访问失败")
		return
	}
	OK(c, list)
}

func addQuickAccess(c *gin.Context) {
	var req knowledgeReq
	if err := c.ShouldBindJSON(&req); err != nil || req.DocID == "" {
		badRequest(c, "请求格式错误")
		return
	}
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	if err := data.AddQuickAccess(book, req.DocID); err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, gin.H{"ok": true})
}

func removeQuickAccess(c *gin.Context) {
	book := c.Query("book")
	if book == "" {
		book = "work"
	}
	if err := data.RemoveQuickAccess(book, c.Param("docId")); err != nil {
		internal(c, "移除快捷访问失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func parseInt(s string, def int) int {
	if s == "" {
		return def
	}
	n := 0
	for _, r := range s {
		if r < '0' || r > '9' {
			return def
		}
		n = n*10 + int(r-'0')
	}
	if n < 1 {
		return def
	}
	return n
}
```

路由注册追加(在 registerKnowledgeRoutes 内):

```go
	r.PATCH("/knowledge/items/archive", archiveItems)
	r.POST("/knowledge/trash/restore", trashRestore)
	r.DELETE("/knowledge/trash/items", trashPurge)
	r.DELETE("/knowledge/trash/empty", trashEmpty)
	r.GET("/knowledge/trash", listTrash)
	r.GET("/knowledge/archive", listArchive)
	r.GET("/knowledge/summary", knowledgeSummary)
	r.GET("/knowledge/quick-access", listQuickAccess)
	r.POST("/knowledge/quick-access", addQuickAccess)
	r.DELETE("/knowledge/quick-access/:docId", removeQuickAccess)
```

- [ ] **Step 4: 跑测试确认通过**

Run: `go test ./server/ -run TestKnowledgeSidebarAPI -v`

Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add server/handlers_knowledge.go server/handlers_knowledge_sidebar_test.go
git commit -m "feat: 知识回收站/归档/汇总/快捷访问 API 路由与冒烟测试"
```

---

# Task 11: 全量回归与自检

**Files:**
- 无新增

- [ ] **Step 1: 跑全量 Go 测试**

Run: `go test ./...`

Expected: 全部 PASS。若 `data_layer_test.go` / `regression_test.go` / `crypto_test.go` / `search_test.go` 中旧断言与新语义冲突(如软删除后文档仍在库中),按新语义修正断言。

- [ ] **Step 2: 编译构建验证**

Run: `go build ./...`

Expected: 无错误。

- [ ] **Step 3: 检查迁移幂等(对既有数据库文件二次启动)**

Run: `go test ./data/ -run TestKnowledgeSidebarMigration -count=1`

Expected: PASS(ensureColumn 幂等,重复迁移不报错)。

- [ ] **Step 4: 提交(若有断言修正)**

```bash
git add -A
git commit -m "test: 知识目录栏重构后端回归适配"
```

---

## 计划自检记录

- Spec 覆盖:book 字段(Task 2/3)、存量迁移(Task 1)、软删除/恢复(Task 5)、归档(Task 6)、彻底删除/清空(Task 7)、分页与汇总(Task 8)、快捷访问(Task 9)、排序与移动(Task 4)、API(Task 10)、回归(Task 11)。
- 类型一致性:所有函数名与签名在任务间一致(`CreateKnowledgeCategory(name, parentID, book)`、`ListKnowledgeCategories(book)`、`ListAllKnowledgeDocuments(book)`、`ReorderTree`、`ReorderDocuments`、`SoftDelete/Restore/Archive/Unarchive/Purge`、`ListTrashItems/ListArchiveItems`、`KnowledgeSummary`、`Add/Remove/ListQuickAccess`)。
- 已知执行注意:Task 5-7 测试中的列表/快捷断言在 Task 8-9 完成后才可全量通过;按任务顺序执行时先注释,后取消。
