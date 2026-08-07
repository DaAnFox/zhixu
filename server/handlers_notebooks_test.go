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
