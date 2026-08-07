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
