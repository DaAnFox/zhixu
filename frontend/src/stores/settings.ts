import { defineStore } from 'pinia'
import { ref } from 'vue'
import { GetSetting, SetSetting } from '../../wailsjs/go/main/App'
import { settingSections } from '../config/settings-schema'
import { shortcutSections } from '../config/settings-schema'
import type { ShortcutFunction } from '../config/settings-schema'

function parseList(raw: string | null): string[] {
  if (!raw) return []
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
  } catch {
    return []
  }
}

export const useSettingsStore = defineStore('settings', () => {
  /**
   * 各模块"隐藏项"集合，键为 `${module}.${item.key}`（如 knowledge.slashHidden）。
   * schema 驱动的通用结构：新增模块设置无需改动本 store。
   */
  const hiddenLists = ref<Record<string, string[]>>({})
  /** 快捷键配置：functionId → 键位数组（未配置的用默认键位） */
  const shortcuts = ref<Record<string, string[]>>({})
  let loaded = false

  /** 读取某设置项的隐藏列表（无则空数组） */
  function listFor(module: string, key: string): string[] {
    return hiddenLists.value[`${module}.${key}`] || []
  }

  async function load() {
    if (loaded) return
    try {
      const keys = settingSections.flatMap(s => s.items.map(i => `${s.module}.${i.key}`))
      const entries = await Promise.all(keys.map(async k => [k, parseList(await GetSetting(k))] as const))
      hiddenLists.value = Object.fromEntries(entries)
      // 快捷键配置
      const raw = await GetSetting('shortcuts')
      shortcuts.value = raw ? (() => {
        try {
          const v = JSON.parse(raw)
          return v && typeof v === 'object' ? v : {}
        } catch {
          return {}
        }
      })() : {}
    } catch (e) {
      console.error('Failed to load settings:', e)
    } finally {
      loaded = true
    }
  }

  /** 写入某设置项的隐藏列表并持久化 */
  async function setHidden(module: string, key: string, list: string[]) {
    hiddenLists.value[`${module}.${key}`] = list
    try {
      await SetSetting(`${module}.${key}`, JSON.stringify(list))
    } catch (e) {
      console.error(`Failed to save setting ${module}.${key}:`, e)
    }
  }

  /** 读取某功能的当前键位（未配置返回默认） */
  function keysFor(id: string): string[] {
    return shortcuts.value[id] ?? shortcutSections.flatMap(s => s.shortcuts).find(f => f.id === id)?.defaultKeys ?? []
  }

  /** 更新某功能键位并持久化（空数组=清除键位） */
  async function setShortcut(id: string, keys: string[]) {
    shortcuts.value[id] = keys
    try {
      await SetSetting('shortcuts', JSON.stringify(shortcuts.value))
    } catch (e) {
      console.error('Failed to save shortcuts:', e)
    }
  }

  /** 重置某模块全部快捷键为默认 */
  async function resetModuleShortcuts(module: string) {
    const defs = shortcutSections.find(s => s.module === module)?.shortcuts ?? []
    for (const f of defs) {
      shortcuts.value[f.id] = [...f.defaultKeys]
    }
    try {
      await SetSetting('shortcuts', JSON.stringify(shortcuts.value))
    } catch (e) {
      console.error('Failed to reset shortcuts:', e)
    }
  }

  return {
    hiddenLists,
    shortcuts,
    listFor,
    load,
    setHidden,
    keysFor,
    setShortcut,
    resetModuleShortcuts,
  }
})
