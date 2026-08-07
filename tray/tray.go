package tray

import (
	"github.com/getlantern/systray"
)

// Run 启动托盘并阻塞;onOpen/onBackup/onQuit 为菜单回调。
func Run(onOpen, onBackup, onQuit func()) {
	systray.Run(
		func() {
			systray.SetTitle("知序")
			systray.SetTooltip("知序 - 本地知识管理")
			if len(iconData) > 0 {
				systray.SetIcon(iconData)
			}
			mOpen := systray.AddMenuItem("打开界面", "打开知序窗口")
			mBackup := systray.AddMenuItem("备份数据库", "备份到 data/backups")
			systray.AddSeparator()
			mQuit := systray.AddMenuItem("退出", "完整退出知序")
			go func() {
				for {
					select {
					case <-mOpen.ClickedCh:
						if onOpen != nil {
							onOpen()
						}
					case <-mBackup.ClickedCh:
						if onBackup != nil {
							onBackup()
						}
					case <-mQuit.ClickedCh:
						if onQuit != nil {
							onQuit()
						}
					}
				}
			}()
		},
		func() {},
	)
}
