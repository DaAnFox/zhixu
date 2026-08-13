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

	t.Run("ReorderAndMove", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		a, err := CreateKnowledgeCategory("甲", nil, "work")
		if err != nil {
			t.Fatalf("create a: %v", err)
		}
		b, err := CreateKnowledgeCategory("乙", nil, "work")
		if err != nil {
			t.Fatalf("create b: %v", err)
		}
		c, err := CreateKnowledgeCategory("丙", nil, "work")
		if err != nil {
			t.Fatalf("create c: %v", err)
		}
		if err := ReorderTree("work", "", []string{c.ID, a.ID, b.ID}); err != nil {
			t.Fatalf("reorder: %v", err)
		}
		list, _ := ListKnowledgeCategories("work")
		if len(list) != 3 || list[0].ID != c.ID || list[1].ID != a.ID || list[2].ID != b.ID {
			t.Fatalf("reorder result wrong: %s,%s,%s", list[0].ID, list[1].ID, list[2].ID)
		}
		// 移动到自身必须失败
		if err := MoveKnowledgeCategory(a.ID, &a.ID); err == nil {
			t.Fatal("expected move to self to fail")
		}
		// c 移到 a 下
		if err := MoveKnowledgeCategory(c.ID, &a.ID); err != nil {
			t.Fatalf("move c under a: %v", err)
		}
		// a 移到其子级 c 下(后代)必须失败
		if err := MoveKnowledgeCategory(a.ID, &c.ID); err == nil {
			t.Fatal("expected move to descendant to fail")
		}
		// 跨账套移动必须失败
		life, _ := CreateKnowledgeCategory("生活根", nil, "life")
		if err := MoveKnowledgeCategory(a.ID, &life.ID); err == nil {
			t.Fatal("expected cross-book move to fail")
		}
		// 移回根级并验证 level 重置
		if err := MoveKnowledgeCategory(c.ID, nil); err != nil {
			t.Fatalf("move c to root: %v", err)
		}
		list, _ = ListKnowledgeCategories("work")
		for _, cat := range list {
			if cat.ID == c.ID && cat.Level != 1 {
				t.Fatalf("expected c level 1, got %d", cat.Level)
			}
		}
	})

	t.Run("TrashFlow", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		cat, err := CreateKnowledgeCategory("待删", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		sub, err := CreateKnowledgeCategory("子目录", &cat.ID, "work")
		if err != nil {
			t.Fatalf("create sub: %v", err)
		}
		d1, err := CreateKnowledgeDocument(sub.ID, "文档A")
		if err != nil {
			t.Fatalf("create doc: %v", err)
		}
		if err := AddQuickAccess("work", d1.ID); err != nil {
			t.Fatalf("add quick access: %v", err)
		}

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
		trash, err := ListTrashItems("work", 1, 20, "")
		if err != nil {
			t.Fatalf("list trash: %v", err)
		}
		if trash.Total != 3 {
			t.Fatalf("expected 3 trash items (category+sub+doc), got %d", trash.Total)
		}
		qa, _ := ListQuickAccess("work")
		if len(qa) != 0 {
			t.Fatalf("expected quick access cleaned, got %d", len(qa))
		}

		if err := RestoreKnowledgeCategory(cat.ID); err != nil {
			t.Fatalf("restore cat: %v", err)
		}
		docs, _ = ListAllKnowledgeDocuments("work")
		if len(docs) != 1 {
			t.Fatalf("expected 1 doc after restore, got %d", len(docs))
		}
	})

	t.Run("ArchiveFlow", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		cat, err := CreateKnowledgeCategory("归档组", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		d1, err := CreateKnowledgeDocument(cat.ID, "归档文")
		if err != nil {
			t.Fatalf("create doc: %v", err)
		}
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
		arc, err := ListArchiveItems("work", 1, 20, "")
		if err != nil {
			t.Fatalf("list archive: %v", err)
		}
		if arc.Total != 2 {
			t.Fatalf("expected 2 archive items, got %d", arc.Total)
		}

		// 归档态文档再删除 → 进入回收站并取消归档
		if err := SoftDeleteKnowledgeDocument(d1.ID); err != nil {
			t.Fatalf("soft delete archived doc: %v", err)
		}
		arc, _ = ListArchiveItems("work", 1, 20, "")
		if arc.Total != 1 {
			t.Fatalf("expected 1 archive item after doc moved to trash, got %d", arc.Total)
		}
		trash, _ := ListTrashItems("work", 1, 20, "")
		if trash.Total != 1 {
			t.Fatalf("expected 1 trash item, got %d", trash.Total)
		}

		// 取消归档:分类恢复,但已删除的文档仍在回收站(不可见)
		if err := UnarchiveKnowledgeCategory(cat.ID); err != nil {
			t.Fatalf("unarchive: %v", err)
		}
		docs, _ = ListAllKnowledgeDocuments("work")
		if len(docs) != 0 {
			t.Fatalf("expected 0 docs after unarchive (doc in trash), got %d", len(docs))
		}
		// 从回收站恢复后才可见
		if err := RestoreKnowledgeDocument(d1.ID); err != nil {
			t.Fatalf("restore doc: %v", err)
		}
		docs, _ = ListAllKnowledgeDocuments("work")
		if len(docs) != 1 {
			t.Fatalf("expected 1 doc after restore, got %d", len(docs))
		}
	})

	t.Run("PurgeFlow", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		cat, err := CreateKnowledgeCategory("物理删", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		d1, err := CreateKnowledgeDocument(cat.ID, "物理文")
		if err != nil {
			t.Fatalf("create doc: %v", err)
		}
		if err := SoftDeleteKnowledgeCategory(cat.ID); err != nil {
			t.Fatalf("soft delete: %v", err)
		}
		if err := PurgeKnowledgeCategory(cat.ID); err != nil {
			t.Fatalf("purge cat: %v", err)
		}
		if _, err := GetKnowledgeDocument(d1.ID); err == nil {
			t.Fatal("expected doc gone after purge")
		}

		// 清空回收站仅影响指定账套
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
		var workCnt, lifeCnt int
		if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = 'work' AND deleted_at IS NOT NULL").Scan(&workCnt); err != nil {
			t.Fatalf("count work trash: %v", err)
		}
		if err := db.QueryRow("SELECT COUNT(*) FROM knowledge_categories WHERE book = 'life' AND deleted_at IS NOT NULL").Scan(&lifeCnt); err != nil {
			t.Fatalf("count life trash: %v", err)
		}
		if workCnt != 0 || lifeCnt != 1 {
			t.Fatalf("expected work 0 / life 1 trash categories, got %d / %d", workCnt, lifeCnt)
		}
	})

	t.Run("TrashPaging", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		cat, err := CreateKnowledgeCategory("分页组", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		for i := 0; i < 25; i++ {
			if _, err := CreateKnowledgeDocument(cat.ID, "文档"); err != nil {
				t.Fatalf("create doc %d: %v", i, err)
			}
		}
		if err := SoftDeleteKnowledgeCategory(cat.ID); err != nil {
			t.Fatalf("soft delete: %v", err)
		}
		page1, err := ListTrashItems("work", 1, 20, "")
		if err != nil {
			t.Fatalf("page1: %v", err)
		}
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
		sum, err := GetKnowledgeSummary("work")
		if err != nil {
			t.Fatalf("summary: %v", err)
		}
		if sum.TrashCount != 26 {
			t.Fatalf("expected trash count 26, got %d", sum.TrashCount)
		}
	})

	t.Run("QuickAccess", func(t *testing.T) {
		if err := InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
			t.Fatalf("init test db: %v", err)
		}
		t.Cleanup(Close)

		cat, err := CreateKnowledgeCategory("快访", nil, "work")
		if err != nil {
			t.Fatalf("create cat: %v", err)
		}
		d1, err := CreateKnowledgeDocument(cat.ID, "常看文档")
		if err != nil {
			t.Fatalf("create d1: %v", err)
		}
		if _, err := CreateKnowledgeDocument(cat.ID, "偶尔文档"); err != nil {
			t.Fatalf("create d2: %v", err)
		}
		if err := AddQuickAccess("work", d1.ID); err != nil {
			t.Fatalf("add: %v", err)
		}
		// 重复添加幂等
		if err := AddQuickAccess("work", d1.ID); err != nil {
			t.Fatalf("add dup should be idempotent: %v", err)
		}
		// 跨账套失败
		if err := AddQuickAccess("life", d1.ID); err == nil {
			t.Fatal("expected cross-book quick access to fail")
		}
		// 分类不是文档,添加失败
		if err := AddQuickAccess("work", cat.ID); err == nil {
			t.Fatal("expected category quick access to fail")
		}
		qa, err := ListQuickAccess("work")
		if err != nil {
			t.Fatalf("list quick: %v", err)
		}
		if len(qa) != 1 || qa[0].DocID != d1.ID || qa[0].DocTitle != "常看文档" {
			t.Fatalf("quick access wrong: %+v", qa)
		}
		if err := RemoveQuickAccess("work", d1.ID); err != nil {
			t.Fatalf("remove: %v", err)
		}
		qa, _ = ListQuickAccess("work")
		if len(qa) != 0 {
			t.Fatalf("expected empty after remove, got %d", len(qa))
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
