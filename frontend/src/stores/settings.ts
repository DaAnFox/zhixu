import { defineStore } from 'pinia'
import { ref } from 'vue'
import { GetSetting, SetSetting } from '../../wailsjs/go/main/App'
import { settingSections } from '../config/settings-schema'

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

  return {
    hiddenLists,
    listFor,
    load,
    setHidden,
  }
})
