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
			Data struct {
				ID string `json:"id"`
			} `json:"data"`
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
		Data struct {
			ID string `json:"id"`
		} `json:"data"`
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
