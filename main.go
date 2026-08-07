package main

import (
	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	// Create an instance of the app structure
	app := NewApp()

	// Create application with options
	err := wails.Run(&options.App{
		Title:     "知序",
		Width:     1024,
		Height:    768,
		MinWidth:  820,
		MinHeight: 600,
		WindowStartState: options.Maximised,
		// 启动时窗口先隐藏，前端就绪后由 runtime.WindowShow() 以最大化状态显示
		// （避免 WebView 渲染完成前闪现 1024x768 的深色小窗——"黑框一闪"）
		StartHidden: true,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 27, G: 38, B: 54, A: 1},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind: []interface{}{
			app,
		},
	})

	if err != nil {
		println("Error:", err.Error())
	}
}
