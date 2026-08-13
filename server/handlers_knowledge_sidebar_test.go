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

	// 创建分类
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/categories", bytes.NewBufferString(`{"name":"接口分类","book":"work"}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("create category: %d %s", w.Code, w.Body.String())
	}
	var cat struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &cat); err != nil {
		t.Fatalf("decode cat: %v", err)
	}

	// 创建文档
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/documents", bytes.NewBufferString(`{"categoryId":"`+cat.Data.ID+`","title":"接口文档"}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("create doc: %d %s", w.Code, w.Body.String())
	}
	var doc struct {
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &doc); err != nil {
		t.Fatalf("decode doc: %v", err)
	}

	// 快捷访问
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/knowledge/quick-access?book=work", bytes.NewBufferString(`{"docId":"`+doc.Data.ID+`"}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("add quick: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/quick-access?book=work", nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"docId":"`+doc.Data.ID+`"`)) {
		t.Fatalf("list quick: %d %s", w.Code, w.Body.String())
	}

	// 归档 → 取消归档
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/items/archive?book=work", bytes.NewBufferString(`{"ids":["`+cat.Data.ID+`"],"archived":true}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("archive: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/summary?book=work", nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"archiveCount":2`)) {
		t.Fatalf("summary after archive: %d %s", w.Code, w.Body.String())
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/knowledge/items/archive?book=work", bytes.NewBufferString(`{"ids":["`+cat.Data.ID+`"],"archived":false}`)))
	if w.Code != http.StatusOK {
		t.Fatalf("unarchive: %d %s", w.Code, w.Body.String())
	}

	// 软删除 → 回收站列表 → 恢复 → 彻底删除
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
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/knowledge/summary?book=work", nil))
	if w.Code != http.StatusOK || !bytes.Contains(w.Body.Bytes(), []byte(`"trashCount":0`)) {
		t.Fatalf("summary after purge: %d %s", w.Code, w.Body.String())
	}
}
