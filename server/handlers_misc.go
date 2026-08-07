package server

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"zhixu/data"
)

type settingReq struct {
	Value string `json:"value"`
}

type hotkeyReq struct {
	Keys []string `json:"keys"`
}

// windowActions 由 main 注入,避免 server 包反向依赖。
var windowActions = struct {
	OpenWindow      func()
	SetWindowHotkey func(keys []string) error
}{}

// SetWindowActions 供 main 注入窗口控制回调。
func SetWindowActions(open func(), setHotkey func([]string) error) {
	windowActions.OpenWindow = open
	windowActions.SetWindowHotkey = setHotkey
}

func registerMiscRoutes(r *gin.RouterGroup) {
	r.GET("/settings/:key", getSetting)
	r.PUT("/settings/:key", setSetting)
	r.POST("/window/open", openWindow)
	r.POST("/window/hotkey", setWindowHotkey)
	r.GET("/search", searchAll)
}

func searchAll(c *gin.Context) {
	q := c.Query("q")
	if q == "" {
		OK(c, []data.SearchResult{})
		return
	}
	results, err := data.Search(q)
	if err != nil {
		internal(c, "检索失败")
		return
	}
	OK(c, results)
}

type cryptoEnableReq struct {
	Mode     string `json:"mode"`
	Password string `json:"password"`
}

func registerCryptoRoutes(r *gin.RouterGroup) {
	r.GET("/crypto/status", cryptoStatus)
	r.POST("/crypto/unlock", cryptoUnlock)
	r.POST("/crypto/enable", cryptoEnable)
}

func cryptoStatus(c *gin.Context) {
	OK(c, data.CryptoStatus())
}

func cryptoUnlock(c *gin.Context) {
	var req cryptoEnableReq
	if err := c.ShouldBindJSON(&req); err != nil || req.Password == "" {
		badRequest(c, "请输入主密码")
		return
	}
	if err := data.UnlockWithPassword(req.Password); err != nil {
		Fail(c, http.StatusForbidden, "unlock_failed", err.Error())
		return
	}
	OK(c, data.CryptoStatus())
}

func cryptoEnable(c *gin.Context) {
	var req cryptoEnableReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.EnableEncryption(req.Mode, req.Password); err != nil {
		badRequest(c, err.Error())
		return
	}
	OK(c, data.CryptoStatus())
}

func getSetting(c *gin.Context) {
	v, err := data.GetSetting(c.Param("key"))
	if err != nil {
		internal(c, "读取设置失败")
		return
	}
	OK(c, gin.H{"key": c.Param("key"), "value": v})
}

func setSetting(c *gin.Context) {
	var req settingReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if err := data.SetSetting(c.Param("key"), req.Value); err != nil {
		internal(c, "保存设置失败")
		return
	}
	OK(c, gin.H{"ok": true})
}

func openWindow(c *gin.Context) {
	if windowActions.OpenWindow != nil {
		windowActions.OpenWindow()
	}
	OK(c, gin.H{"ok": true})
}

func setWindowHotkey(c *gin.Context) {
	var req hotkeyReq
	if err := c.ShouldBindJSON(&req); err != nil {
		badRequest(c, "请求格式错误")
		return
	}
	if windowActions.SetWindowHotkey != nil {
		if err := windowActions.SetWindowHotkey(req.Keys); err != nil {
			internal(c, "热键注册失败")
			return
		}
	}
	OK(c, gin.H{"ok": true})
}
