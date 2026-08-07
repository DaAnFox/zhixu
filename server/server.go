package server

import (
	"io/fs"
	"net/http"
	"strings"

	"github.com/gin-gonic/gin"
)

// NewRouter 构建路由。assets 为前端静态资源(由 main 通过 go:embed 注入),
// 为 nil(测试环境)时仅注册 API。
func NewRouter(assets fs.FS) *gin.Engine {
	r := gin.New()
	r.Use(gin.Logger(), gin.Recovery())

	api := r.Group("/api")
	api.GET("/system/health", func(c *gin.Context) {
		OK(c, gin.H{"status": "ok"})
	})
	registerProjectRoutes(api)
	registerTaskRoutes(api)
	registerNotebookRoutes(api)
	registerKnowledgeRoutes(api)
	registerMiscRoutes(api)

	if assets != nil {
		sub, err := fs.Sub(assets, "frontend/dist")
		if err != nil {
			panic("frontend/dist not found in embedded assets: " + err.Error())
		}
		r.NoRoute(func(c *gin.Context) {
			path := c.Request.URL.Path
			if strings.HasPrefix(path, "/api/") {
				notFound(c, "接口不存在")
				return
			}
			// 静态文件存在则直接服务,否则回退 index.html(SPA)
			if _, err := fs.Stat(sub, strings.TrimPrefix(path, "/")); err == nil {
				c.FileFromFS(path, http.FS(sub))
				return
			}
			c.FileFromFS("/", http.FS(sub))
		})
		r.StaticFS("/", http.FS(sub))
	} else {
		r.NoRoute(func(c *gin.Context) {
			if strings.HasPrefix(c.Request.URL.Path, "/api/") {
				notFound(c, "接口不存在")
				return
			}
			c.String(http.StatusOK, "assets not provided (test mode)")
		})
	}
	return r
}
