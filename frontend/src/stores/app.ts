import {defineStore} from 'pinia'
import {ref} from 'vue'

const STORAGE_KEY = 'zhixu_settings'

function loadSettings() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) {
      return JSON.parse(saved)
    }
  } catch {
    // ignore
  }
  return {sidebarCollapsed: false}
}

const savedSettings = loadSettings()

export const useAppStore = defineStore('app', () => {
  const sidebarCollapsed = ref(savedSettings.sidebarCollapsed || false)

  function saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        sidebarCollapsed: sidebarCollapsed.value,
      }))
    } catch {
      // ignore
    }
  }

  function toggleSidebar() {
    sidebarCollapsed.value = !sidebarCollapsed.value
    saveSettings()
  }

  function setSidebarCollapsed(v: boolean) {
    sidebarCollapsed.value = v
    saveSettings()
  }

  return {
    sidebarCollapsed,
    toggleSidebar,
    setSidebarCollapsed,
  }
})
