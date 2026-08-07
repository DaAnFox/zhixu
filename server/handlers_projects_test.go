package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"zhixu/data"
)

func newTestRouter(t *testing.T) (http.Handler, func()) {
	t.Helper()
	if err := data.InitDBTest(filepath.Join(t.TempDir(), "test.db")); err != nil {
		t.Fatalf("init db: %v", err)
	}
	return NewRouter(nil), data.Close
}

func TestProjectCRUD(t *testing.T) {
	r, closeDB := newTestRouter(t)
	defer closeDB()

	// 创建
	body, _ := json.Marshal(map[string]any{"name": "测试项目"})
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/projects", bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("create status = %d, body=%s", w.Code, w.Body.String())
	}
	var resp struct {
		Data data.Project `json:"data"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if resp.Data.Name != "测试项目" {
		t.Fatalf("name = %q", resp.Data.Name)
	}
	id := resp.Data.ID

	// 列表
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/projects", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("list status = %d", w.Code)
	}

	// 重命名
	body, _ = json.Marshal(map[string]any{"name": "改名"})
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/api/projects/"+id, bytes.NewReader(body)))
	if w.Code != http.StatusOK {
		t.Fatalf("rename status = %d", w.Code)
	}

	// 删除
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodDelete, "/api/projects/"+id, nil))
	if w.Code != http.StatusOK {
		t.Fatalf("delete status = %d", w.Code)
	}
}
