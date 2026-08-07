import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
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

  // ── 暂存层（设置页修改先写 draft，点击保存后落盘生效） ──
  const draftHidden = ref<Record<string, string[]>>({})
  const draftValues = ref<Record<string, string>>({})
  const draftShortcuts = ref<Record<string, string[]>>({})
  let loaded = false

  /** 是否存在未保存的修改 */
  const hasDraft = computed(() =>
    Object.keys(draftValues.value).length > 0 ||
    Object.keys(draftHidden.value).length > 0 ||
    Object.keys(draftShortcuts.value).length > 0
  )

  /** 读取某设置项的隐藏列表（已保存值，外部消费方） */
  function listFor(module: string, key: string): string[] {
    return hiddenLists.value[`${module}.${key}`] || []
  }

  /** 读取暂存隐藏列表（设置页展示，draft 优先） */
  function draftListFor(module: string, key: string): string[] {
    return draftHidden.value[`${module}.${key}`] ?? hiddenLists.value[`${module}.${key}`] ?? []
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

  /** 写入暂存隐藏列表（保存时落盘） */
  async function setHidden(module: string, key: string, list: string[]) {
    draftHidden.value[`${module}.${key}`] = [...list]
  }

  /** 读取单选设置值（已保存值，外部消费方） */
  function getValue(module: string, key: string): string {
    return values.value[`${module}.${key}`] || ''
  }

  /** 读取暂存单选值（设置页展示，draft 优先） */
  function draftValue(module: string, key: string): string {
    return draftValues.value[`${module}.${key}`] ?? values.value[`${module}.${key}`] ?? ''
  }

  /** 写入暂存单选值（保存时落盘） */
  async function setValue(module: string, key: string, value: string) {
    draftValues.value[`${module}.${key}`] = value
  }

  /** 读取某功能的当前键位（未配置返回默认） */
  function keysFor(id: string): string[] {
    return shortcuts.value[id] ?? shortcutSections.flatMap(s => s.shortcuts).find(f => f.id === id)?.defaultKeys ?? []
  }

  /** 读取暂存键位（设置页展示，draft 优先） */
  function draftKeysFor(id: string): string[] {
    return draftShortcuts.value[id] ?? shortcuts.value[id] ?? shortcutSections.flatMap(s => s.shortcuts).find(f => f.id === id)?.defaultKeys ?? []
  }

  /** 更新暂存键位（空数组=清除键位，保存时落盘） */
  async function setShortcut(id: string, keys: string[]) {
    draftShortcuts.value[id] = [...keys]
  }

  /** 重置某模块全部快捷键为默认（写入暂存，保存时生效） */
  async function resetModuleShortcuts(module: string) {
    const defs = shortcutSections.find(s => s.module === module)?.shortcuts ?? []
    for (const f of defs) {
      draftShortcuts.value[f.id] = [...f.defaultKeys]
    }
  }

  /** 保存全部暂存修改：批量落盘并立即生效 */
  async function save() {
    const writes: Promise<void>[] = []
    for (const [k, v] of Object.entries(draftValues.value)) {
      writes.push(SetSetting(k, v))
    }
    for (const [k, v] of Object.entries(draftHidden.value)) {
      writes.push(SetSetting(k, JSON.stringify(v)))
    }
    if (Object.keys(draftShortcuts.value).length > 0) {
      writes.push(SetSetting('shortcuts', JSON.stringify({...shortcuts.value, ...draftShortcuts.value})))
    }
    try {
      await Promise.all(writes)
      // 暂存合并到已保存
      values.value = {...values.value, ...draftValues.value}
      hiddenLists.value = {...hiddenLists.value, ...draftHidden.value}
      shortcuts.value = {...shortcuts.value, ...draftShortcuts.value}
    } catch (e) {
      console.error('Failed to save settings:', e)
      return false
    }
    draftValues.value = {}
    draftHidden.value = {}
    draftShortcuts.value = {}
    return true
  }

  /** 丢弃全部暂存修改（恢复已保存值） */
  function discard() {
    draftValues.value = {}
    draftHidden.value = {}
    draftShortcuts.value = {}
  }

  function setEngineShortcuts(list: any[]) {
    engineShortcuts.value = list
  }

  return {
    hiddenLists,
    shortcuts,
    values,
    listFor,
    draftListFor,
    getValue,
    draftValue,
    setValue,
    hasDraft,
    load,
    setHidden,
    keysFor,
    draftKeysFor,
    setShortcut,
    resetModuleShortcuts,
    save,
    discard,
    engineShortcuts,
    setEngineShortcuts,
  }
})
