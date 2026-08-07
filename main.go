package main

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"zhixu/browser"
	"zhixu/data"
	"zhixu/server"
	"zhixu/tray"
)

const (
	listenAddr = "127.0.0.1:17321"
	appURL     = "http://127.0.0.1:17321"
)

//go:embed all:frontend/dist
var distFS embed.FS

var (
	httpServer *http.Server
	lastOpenAt time.Time
)

func main() {
	// 单实例:端口已被本程序占用 → 唤起浏览器后退出
	if alreadyRunning() {
		_ = browser.OpenAppWindow(appURL)
		return
	}

	if err := data.InitDB(); err != nil {
		fatal("数据库初始化失败", err)
	}
	defer data.Close()

	if err := data.InitCrypto(); err != nil {
		fatal("加密模块初始化失败", err)
	}

	// 启用加密时:先文件级备份,再迁移存量明文
	if st := data.CryptoStatus(); st["enabled"].(bool) {
		if _, _, err := data.BackupDatabase(); err == nil {
			if _, err := data.MigratePlaintext(); err != nil {
				fatal("明文迁移失败", err)
			}
		}
	}

	// 启动时清理历史空日记(沿用原逻辑)
	_ = data.CleanAllEmptyDiaries(time.Now().Format("2006-01-02"))

	dist, err := fs.Sub(distFS, "frontend/dist")
	if err != nil {
		fatal("前端资源嵌入失败", err)
	}
	router := server.NewRouter(dist)
	httpServer = &http.Server{Addr: listenAddr, Handler: router}
	server.SetWindowActions(openWindow, setWindowHotkey)
	go func() {
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			fatal("HTTP 服务启动失败", err)
		}
	}()

	waitReady()
	_ = browser.OpenAppWindow(appURL)

	// 全局热键 Ctrl+Shift+X:唤起界面
	mods, vk := keyToModsVk([]string{"ctrl", "shift", "x"})
	if err := registerWindowHotkey(mods, vk, openWindow); err != nil {
		logError("热键注册失败", err)
	}

	// 托盘常驻(阻塞)
	tray.Run(openWindow, doBackup, doQuit)
}

// openWindow 唤起界面(10 秒内幂等)。
func openWindow() {
	if time.Since(lastOpenAt) < 10*time.Second {
		return
	}
	lastOpenAt = time.Now()
	if err := browser.OpenAppWindow(appURL); err != nil {
		logError("打开浏览器失败", err)
	}
}

// setWindowHotkey 供设置页修改热键。
func setWindowHotkey(keys []string) error {
	mods, vk := keyToModsVk(keys)
	if vk == 0 || mods == 0 {
		unregisterWindowHotkey()
		return nil
	}
	return registerWindowHotkey(mods, vk, openWindow)
}

func doBackup() {
	if _, _, err := data.BackupDatabase(); err != nil {
		logError("备份数据库失败", err)
	}
}

func doQuit() {
	unregisterWindowHotkey()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if httpServer != nil {
		_ = httpServer.Shutdown(ctx)
	}
	data.Close()
	os.Exit(0)
}

func alreadyRunning() bool {
	client := &http.Client{Timeout: 500 * time.Millisecond}
	resp, err := client.Get(appURL + "/api/system/health")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func waitReady() {
	for i := 0; i < 50; i++ {
		if alreadyRunning() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

func fatal(msg string, err error) {
	logError(msg, err)
	os.Exit(1)
}

func logError(msg string, err error) {
	dir := data.GetDataDir()
	_ = os.MkdirAll(dir, 0755)
	f, ferr := os.OpenFile(filepath.Join(dir, "error.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0644)
	if ferr == nil {
		_, _ = fmt.Fprintf(f, "%s %s: %v\n", time.Now().Format(time.RFC3339), msg, err)
		_ = f.Close()
	}
}
