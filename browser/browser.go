package browser

import (
	"os"
	"os/exec"
	"runtime"
)

var edgeCandidates = []string{
	`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`,
	`C:\Program Files\Microsoft\Edge\Application\msedge.exe`,
}

var chromeCandidates = []string{
	`C:\Program Files\Google\Chrome\Application\chrome.exe`,
	`C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`,
}

// FindExecutable 返回可用的浏览器路径;优先 Edge,其次 Chrome,都没有返回 ""。
func FindExecutable() string {
	for _, p := range edgeCandidates {
		if fileExists(p) {
			return p
		}
	}
	for _, p := range chromeCandidates {
		if fileExists(p) {
			return p
		}
	}
	return ""
}

// OpenAppWindow 以无边框 App 模式打开 url;无 Edge/Chrome 时退回默认浏览器。
func OpenAppWindow(url string) error {
	if exe := FindExecutable(); exe != "" {
		cmd := exec.Command(exe, "--app="+url, "--window-size=1280,820")
		return cmd.Start()
	}
	return openDefaultBrowser(url)
}

func openDefaultBrowser(url string) error {
	if runtime.GOOS == "windows" {
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	}
	return exec.Command("xdg-open", url).Start()
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}
