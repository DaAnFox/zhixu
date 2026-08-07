package browser

import (
	"runtime"
	"testing"
)

func TestFindExecutable(t *testing.T) {
	// Windows 上应能探测到 Edge(本机已安装);其他平台允许返回空串但不崩溃。
	got := FindExecutable()
	if runtime.GOOS == "windows" && got == "" {
		t.Skip("本机未安装 Edge/Chrome,跳过断言")
	}
	if got != "" {
		if !fileExists(got) {
			t.Fatalf("探测到的路径不存在: %s", got)
		}
	}
}

func TestOpenAppWindow(t *testing.T) {
	// 只验证启动调用不 panic;不等待进程退出。
	_ = OpenAppWindow("http://127.0.0.1:17321")
}
