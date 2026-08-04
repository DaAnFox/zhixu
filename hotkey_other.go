//go:build !windows

package main

// 非 Windows 平台的空实现（保持编译兼容）
func registerWindowHotkey(mods, vk uintptr, toggle func()) error { return nil }
func unregisterWindowHotkey()                                     {}
func keyToModsVk(keys []string) (uintptr, uintptr)               { return 0, 0 }
