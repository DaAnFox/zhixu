package server

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestImportFile(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	fw, _ := w.CreateFormFile("file", "note.md")
	_, _ = fw.Write([]byte("# 标题\n正文内容"))
	_ = w.Close()

	req := httptest.NewRequest(http.MethodPost, "/api/files/import", &buf)
	req.Header.Set("Content-Type", w.FormDataContentType())
	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusOK {
		t.Fatalf("import status = %d, body=%s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "正文内容") {
		t.Fatalf("import body 缺少文本: %s", resp.Body.String())
	}
}

func TestBackupData(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	resp := httptest.NewRecorder()
	r.ServeHTTP(resp, httptest.NewRequest(http.MethodPost, "/api/files/backup", nil))
	if resp.Code != http.StatusOK {
		t.Fatalf("backup status = %d, body=%s", resp.Code, resp.Body.String())
	}
	var out struct {
		Data struct {
			Path string `json:"path"`
			Size int64  `json:"size"`
		} `json:"data"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &out); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if out.Data.Path == "" {
		t.Fatal("backup path 为空")
	}
	if fi, err := os.Stat(out.Data.Path); err != nil || !fi.IsDir() {
		t.Fatalf("backup 目录不存在: %v", err)
	}
}

func TestExportWord(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	// 创建分类与文档
	body, _ := json.Marshal(map[string]any{"name": "导出测试"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/categories", bytes.NewReader(body)))
	var cat struct {
		Data struct{ ID string `json:"id"` } `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &cat)

	body, _ = json.Marshal(map[string]any{"categoryId": cat.Data.ID, "title": "周报"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/documents", bytes.NewReader(body)))
	var doc struct {
		Data struct{ ID string `json:"id"` } `json:"data"`
	}
	json.Unmarshal(w.Body.Bytes(), &doc)

	// 更新正文
	body, _ = json.Marshal(map[string]any{"updates": map[string]any{"content": "<p>本周完成重构。</p>"}})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/documents/"+doc.Data.ID, bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("update doc: %d", w.Code)
	}

	// 导出
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/files/export-word/"+doc.Data.ID, nil))
	if w.Code != http.StatusOK {
		t.Fatalf("export status = %d", w.Code)
	}
	if ct := w.Header().Get("Content-Type"); !strings.Contains(ct, "wordprocessingml") {
		t.Fatalf("Content-Type = %q", ct)
	}
	if len(w.Body.Bytes()) < 100 {
		t.Fatalf("docx 内容过短: %d", len(w.Body.Bytes()))
	}
}
