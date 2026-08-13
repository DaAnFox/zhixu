package data

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite"
)

var db *sql.DB

// GetDataDir returns the data directory (exe-relative)
func GetDataDir() string {
	exe, _ := os.Executable()
	return filepath.Join(filepath.Dir(exe), "data")
}

// InitDB initializes SQLite database
func InitDB() error {
	dataDir := GetDataDir()
	if err := os.MkdirAll(dataDir, 0755); err != nil {
		return fmt.Errorf("create data dir: %w", err)
	}

	dbPath := filepath.Join(dataDir, "zhixu.db")
	var err error
	db, err = sql.Open("sqlite", dbPath+"?_journal_mode=WAL&_busy_timeout=5000")
	if err != nil {
		return fmt.Errorf("open db: %w", err)
	}

	if err = db.Ping(); err != nil {
		return fmt.Errorf("ping db: %w", err)
	}

	if err = migrate(); err != nil {
		return fmt.Errorf("migrate: %w", err)
	}

	// 初始化默认数据：3个笔记本（PRD 4.2.1）
	if err = seedDefaults(); err != nil {
		return fmt.Errorf("seed defaults: %w", err)
	}

	return nil
}

func migrate() error {
	schema := `
	CREATE TABLE IF NOT EXISTS projects (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'active',
		created_at TEXT NOT NULL,
		sort_order INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS tasks (
		id TEXT PRIMARY KEY,
		project_id TEXT NOT NULL REFERENCES projects(id),
		name TEXT NOT NULL,
		priority TEXT NOT NULL DEFAULT 'medium',
		status TEXT NOT NULL DEFAULT 'todo',
		due_date TEXT,
		description TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS follow_ups (
		id TEXT PRIMARY KEY,
		task_id TEXT NOT NULL REFERENCES tasks(id),
		date TEXT NOT NULL,
		text TEXT NOT NULL
	);

	CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
	CREATE INDEX IF NOT EXISTS idx_follow_ups_task ON follow_ups(task_id);

	CREATE TABLE IF NOT EXISTS notebooks (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'open',
		created_at TEXT NOT NULL,
		sort_order INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS diaries (
		id TEXT PRIMARY KEY,
		notebook_id TEXT NOT NULL REFERENCES notebooks(id),
		date TEXT NOT NULL,
		title TEXT NOT NULL,
		weather TEXT,
		mood TEXT,
		content TEXT NOT NULL DEFAULT '',
		tags TEXT NOT NULL DEFAULT '[]',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS diary_tags (
		id TEXT PRIMARY KEY,
		notebook_id TEXT NOT NULL REFERENCES notebooks(id),
		name TEXT NOT NULL,
		UNIQUE(notebook_id, name)
	);

	CREATE INDEX IF NOT EXISTS idx_diaries_notebook ON diaries(notebook_id);
	CREATE INDEX IF NOT EXISTS idx_diaries_date ON diaries(date);
	CREATE INDEX IF NOT EXISTS idx_diary_tags_notebook ON diary_tags(notebook_id);

	CREATE TABLE IF NOT EXISTS knowledge_categories (
		id TEXT PRIMARY KEY,
		name TEXT NOT NULL,
		parent_id TEXT,
		level INTEGER NOT NULL DEFAULT 1,
		sort_order INTEGER NOT NULL DEFAULT 0
	);

	CREATE TABLE IF NOT EXISTS knowledge_documents (
		id TEXT PRIMARY KEY,
		category_id TEXT NOT NULL REFERENCES knowledge_categories(id),
		title TEXT NOT NULL,
		content TEXT NOT NULL DEFAULT '',
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL
	);

	CREATE TABLE IF NOT EXISTS backlinks (
		source_doc_id TEXT NOT NULL REFERENCES knowledge_documents(id),
		target_doc_id TEXT NOT NULL REFERENCES knowledge_documents(id),
		context TEXT NOT NULL,
		PRIMARY KEY (source_doc_id, target_doc_id)
	);

	CREATE TABLE IF NOT EXISTS settings (
		key TEXT PRIMARY KEY,
		value TEXT NOT NULL DEFAULT '',
		updated_at TEXT NOT NULL
	);

	CREATE INDEX IF NOT EXISTS idx_knowledge_docs_category ON knowledge_documents(category_id);
	CREATE INDEX IF NOT EXISTS idx_backlinks_target ON backlinks(target_doc_id);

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
	`
	_, err := db.Exec(schema)
	if err != nil {
		return err
	}

	// 增量迁移：tasks.assignee（负责人字段, PRD TODO 任务详情）
	if _, err := ensureColumn("tasks", "assignee", "TEXT"); err != nil {
		return err
	}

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

// ensureColumn 幂等增量迁移：若表缺少指定列则 ALTER TABLE 添加；返回是否本次新增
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

// InitDBTest initializes SQLite in-memory database for testing
func InitDBTest(dsn string) error {
	var err error
	db, err = sql.Open("sqlite", dsn)
	if err != nil {
		return fmt.Errorf("open test db: %w", err)
	}
	if err = migrate(); err != nil {
		return err
	}
	return seedDefaults()
}

// GetDB returns the database connection
func GetDB() *sql.DB {
	return db
}

// Close closes the database
func Close() {
	if db != nil {
		db.Close()
	}
}

// seedDefaults creates initial data per PRD requirements
func seedDefaults() error {
	// Only create if not exist — idempotent
	var count int
	err := db.QueryRow("SELECT COUNT(*) FROM notebooks").Scan(&count)
	if err != nil {
		return err
	}
	if count > 0 {
		return nil // already seeded
	}

	defaults := []string{"工作", "学习", "生活"}
	for _, name := range defaults {
		id := uuid.New().String()
		now := time.Now().Format(time.RFC3339)
		_, err := db.Exec("INSERT INTO notebooks (id, name, status, created_at, sort_order) VALUES (?, ?, 'open', ?, ?)",
			id, name, now, 0)
		if err != nil {
			return fmt.Errorf("seed notebook %s: %w", name, err)
		}
	}
	return nil
}
