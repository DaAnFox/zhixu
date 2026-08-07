package data

import (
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
	if title == "" {
		// 仅内容更新时保留旧标题,避免覆盖为空
		var old string
		_ = db.QueryRow("SELECT title FROM search_snapshot WHERE doc_type = ? AND doc_id = ?", docType, docID).Scan(&old)
		title = old
	}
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
			out := make([]SearchResult, 0)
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
	out := make([]SearchResult, 0)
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
