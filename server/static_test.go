package server

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// TestStaticServing 验证静态资源托管与 SPA fallback(httptest,不启动真实服务)。
func TestStaticServing(t *testing.T) {
	// 从测试文件位置推导项目根,不依赖进程 cwd
	_, file, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("runtime.Caller failed")
	}
	projectRoot := filepath.Dir(filepath.Dir(file)) // server/ -> 项目根
	assets := os.DirFS(filepath.Join(projectRoot, "frontend", "dist"))
	r := NewRouter(assets)

	// 首页返回 index.html(含 app 挂载点)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("index status = %d", w.Code)
	}
	if !strings.Contains(w.Body.String(), "id=\"app\"") {
		t.Fatalf("index body 缺少 app 挂载点")
	}

	// SPA fallback:未知前端路径回退 index.html
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/knowledge", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("spa fallback status = %d", w.Code)
	}

	// API 未知路径返回 404 JSON
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/api/nope", nil))
	if w.Code != http.StatusNotFound {
		t.Fatalf("api 404 status = %d", w.Code)
	}
}
