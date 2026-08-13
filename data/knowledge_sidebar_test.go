package data

import (
	"path/filepath"
	"testing"
)

// TestKnowledgeSidebar 目录栏重构数据层测试(每个子测试独立建库)
func TestKnowledgeSidebar(t *testing.T) {
	t.Run("Migration", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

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

		// 新建分类与文档后 book/sort_order 自动生成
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
	})

	t.Run("CategoryBookIsolation", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		if _, err := CreateKnowledgeCategory("工作分类", nil, "work"); err != nil {
			t.Fatalf("create work cat: %v", err)
		}
		if _, err := CreateKnowledgeCategory("学习分类", nil, "study"); err != nil {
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
	})

	t.Run("DocumentBookAndSort", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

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
	})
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
