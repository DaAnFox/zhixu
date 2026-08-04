//go:build windows

package main

import (
	"syscall"
	"unsafe"
)

var (
	user32               = syscall.NewLazyDLL("user32.dll")
	procRegisterClassExW = user32.NewProc("RegisterClassExW")
	procCreateWindowExW  = user32.NewProc("CreateWindowExW")
	procDefWindowProcW   = user32.NewProc("DefWindowProcW")
	procRegisterHotKey   = user32.NewProc("RegisterHotKey")
	procUnregisterHotKey = user32.NewProc("UnregisterHotKey")
	procDestroyWindow    = user32.NewProc("DestroyWindow")
)

const (
	wmHotkey   = 0x0312
	modAlt     = 0x0001
	modControl = 0x0002
	modShift   = 0x0004
	modWin     = 0x0008
	hotkeyID   = 0x1001
)

var (
	hotkeyHWND  uintptr
	hotkeyMods  uintptr
	hotkeyVK    uintptr
	hotkeyReg   bool
	hotkeyClass string
	windowToggle func()
)

// hotkeyWndProc 处理隐藏消息窗口的 WM_HOTKEY
func hotkeyWndProc(hwnd, msg, wParam, lParam uintptr) uintptr {
	if msg == wmHotkey && wParam == hotkeyID {
		if windowToggle != nil {
			windowToggle()
		}
		return 0
	}
	r, _, _ := procDefWindowProcW.Call(hwnd, msg, wParam, lParam)
	return r
}

// registerWindowHotkey 注册全局热键：创建隐藏消息窗口接收 WM_HOTKEY
func registerWindowHotkey(mods, vk uintptr, toggle func()) error {
	unregisterWindowHotkey()
	windowToggle = toggle

	className := "ZhixuHotkeyWindow"
	clsNameUtf16, err := syscall.UTF16PtrFromString(className)
	if err != nil {
		return err
	}
	wndProc := syscall.NewCallback(hotkeyWndProc)

	// WNDCLASSEXW（64 位：cbSize 4 + style 4 + lpfnWndProc 8 + cbClsExtra 4 + cbWndExtra 4 + hInstance 8 + hIcon 8 + hCursor 8 + hbrBackground 8 + lpszMenuName 8 + lpszClassName 8 + hIconSm 8）
	wc := make([]byte, 80)
	// cbSize
	*(*uint32)(unsafe.Pointer(&wc[0])) = 80
	// style
	*(*uint32)(unsafe.Pointer(&wc[4])) = 0
	// lpfnWndProc
	*(*uintptr)(unsafe.Pointer(&wc[8])) = wndProc
	// cbClsExtra / cbWndExtra
	*(*uint32)(unsafe.Pointer(&wc[16])) = 0
	*(*uint32)(unsafe.Pointer(&wc[20])) = 0
	// hInstance
	*(*uintptr)(unsafe.Pointer(&wc[24])) = 0
	// hIcon / hCursor / hbrBackground
	*(*uintptr)(unsafe.Pointer(&wc[32])) = 0
	*(*uintptr)(unsafe.Pointer(&wc[40])) = 0
	*(*uintptr)(unsafe.Pointer(&wc[48])) = 0
	// lpszMenuName / lpszClassName
	*(*uintptr)(unsafe.Pointer(&wc[56])) = 0
	*(*uintptr)(unsafe.Pointer(&wc[64])) = uintptr(unsafe.Pointer(clsNameUtf16))
	// hIconSm
	*(*uintptr)(unsafe.Pointer(&wc[72])) = 0

	atom, _, errCall := procRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc[0])))
	if atom == 0 && errCall != syscall.Errno(0) {
		return errCall
	}
	hotkeyClass = className

	// CreateWindowExW(0, className, "", 0, 0,0,0,0, 0, 0, 0, 0)
	hwnd, _, errCall2 := procCreateWindowExW.Call(
		0,
		uintptr(unsafe.Pointer(clsNameUtf16)),
		uintptr(unsafe.Pointer(clsNameUtf16)),
		0, 0, 0, 0, 0,
		0, 0, 0, 0,
	)
	if hwnd == 0 {
		return errCall2
	}
	hotkeyHWND = hwnd

	// RegisterHotKey(hwnd, id, mods, vk)
	r, _, errCall3 := procRegisterHotKey.Call(hwnd, hotkeyID, mods, vk)
	if r == 0 {
		procDestroyWindow.Call(hwnd)
		hotkeyHWND = 0
		return errCall3
	}
	hotkeyMods = mods
	hotkeyVK = vk
	hotkeyReg = true
	return nil
}

// unregisterWindowHotkey 注销热键并销毁隐藏窗口
func unregisterWindowHotkey() {
	if hotkeyHWND != 0 {
		if hotkeyReg {
			procUnregisterHotKey.Call(hotkeyHWND, hotkeyID)
			hotkeyReg = false
		}
		procDestroyWindow.Call(hotkeyHWND)
		hotkeyHWND = 0
	}
}

// keyToModsVk 将 ['ctrl','shift','x'] 转为 (mods, vk)
func keyToModsVk(keys []string) (uintptr, uintptr) {
	var mods uintptr
	var vk uintptr
	for _, k := range keys {
		switch k {
		case "ctrl":
			mods |= modControl
		case "alt":
			mods |= modAlt
		case "shift":
			mods |= modShift
		case "win":
			mods |= modWin
		default:
			// 单字符键 → 虚拟键码（大写字母）
			if len(k) == 1 {
				ch := k[0]
				if ch >= 'a' && ch <= 'z' {
					vk = uintptr(ch - 'a' + 'A')
				} else {
					vk = uintptr(ch)
				}
			}
		}
	}
	return mods, vk
}
