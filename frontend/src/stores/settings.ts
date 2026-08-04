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
  /** 单选类设置值：`${module}.${key}` → value */
  const values = ref<Record<string, string>>({})
  /** 快捷键配置：functionId → 键位数组（未配置的用默认键位） */
  const shortcuts = ref<Record<string, string[]>>({})
  /** 引擎内置快捷键清单（知识模块加载后写入，设置页读取展示） */
  const engineShortcuts = ref<any[]>([])
  let loaded = false

  /** 读取某设置项的隐藏列表（无则空数组） */
  function listFor(module: string, key: string): string[] {
    return hiddenLists.value[`${module}.${key}`] || []
  }

  async function load() {
    if (loaded) return
    try {
      const keys = settingSections.flatMap(s => s.items.map(i => `${s.module}.${i.key}`))
      const listKeys = settingSections.flatMap(s => s.items.filter(i => i.type !== 'select' && i.type !== 'boolean').map(i => `${s.module}.${i.key}`))
      const selectKeys = keys.filter(k => !listKeys.includes(k))
      const entries = await Promise.all(listKeys.map(async k => [k, parseList(await GetSetting(k))] as const))
      hiddenLists.value = Object.fromEntries(entries)
      const valueEntries = await Promise.all(selectKeys.map(async k => [k, await GetSetting(k)] as const))
      values.value = Object.fromEntries(valueEntries)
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

  /** 读取单选设置值（未配置返回空） */
  function getValue(module: string, key: string): string {
    return values.value[`${module}.${key}`] || ''
  }

  /** 写入单选设置值并持久化 */
  async function setValue(module: string, key: string, value: string) {
    values.value[`${module}.${key}`] = value
    try {
      await SetSetting(`${module}.${key}`, value)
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

  function setEngineShortcuts(list: any[]) {
    engineShortcuts.value = list
  }

  return {
    hiddenLists,
    shortcuts,
    values,
    listFor,
    getValue,
    setValue,
    load,
    setHidden,
    keysFor,
    setShortcut,
    resetModuleShortcuts,
    engineShortcuts,
    setEngineShortcuts,
  }
})
