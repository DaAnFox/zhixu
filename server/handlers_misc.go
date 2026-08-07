package server

import (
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
