<script lang="ts" setup>
import {computed, onMounted, onUnmounted} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useAppStore} from './stores/app'
import {themeConfig} from './config/antd-theme'
import {Menu} from 'ant-design-vue'
import {AppstoreOutlined, BookOutlined, BulbOutlined, SettingOutlined} from '@ant-design/icons-vue'

const route = useRoute()
const router = useRouter()
const store = useAppStore()

const navItems = [
  {key: 'projects', icon: 'kanban', label: '待办'},
  {key: 'notes', icon: 'book-open', label: '日志'},
  {key: 'knowledge', icon: 'brain', label: '知识'},
  {key: 'settings', icon: 'settings', label: '设置'},
]

const currentNav = computed(() => route.name as string)

function navigateTo(key: string) {
  router.push({name: key})
}

function handleMenuClick(e: {key: string|number}) {
  navigateTo(String(e.key))
}

// Global keyboard shortcuts (window-level)
function onGlobalKeydown(e: KeyboardEvent) {
  // Module shortcuts: ⌘1-4
  if ((e.metaKey || e.ctrlKey) && ['1', '2', '3', '4'].includes(e.key)) {
    e.preventDefault()
    const idx = parseInt(e.key) - 1
    if (idx < navItems.length) navigateTo(navItems[idx].key)
  }
  // ⌘N: new item will be added per module
  // ⌘S: save will be added per module
}

onMounted(() => window.addEventListener('keydown', onGlobalKeydown))
onUnmounted(() => window.removeEventListener('keydown', onGlobalKeydown))
</script>

<template>
  <a-config-provider :theme="themeConfig">
  <div class="h-screen overflow-hidden">

    <!-- LEFT SIDEBAR: 固定 50px 图标导航（所有模块统一，不展开） -->
    <aside class="fixed left-0 top-0 bottom-0 z-20 flex flex-col transition-all duration-200 ease-out overflow-hidden"
         :style="{
           width: '50px',
           background: 'var(--card)',
           borderRight: '1px solid var(--border)'
         }">
      <!-- Nav items as Ant Design Vue Menu (icon-only) -->
      <a-menu mode="inline"
              :inlineCollapsed="true"
              :selectedKeys="[currentNav]"
              @click="handleMenuClick"
              class="flex-1 border-r-0"
              :style="{
                background: 'transparent',
                borderInlineEnd: 'none',
                paddingTop: '8px',
              }">
        <a-menu-item key="projects" class="!flex !items-center !rounded-[var(--radius-md)]">
          <template #icon><AppstoreOutlined /></template>
          <span>待办</span>
        </a-menu-item>
        <a-menu-item key="notes" class="!flex !items-center !rounded-[var(--radius-md)]">
          <template #icon><BookOutlined /></template>
          <span>日志</span>
        </a-menu-item>
        <a-menu-item key="knowledge" class="!flex !items-center !rounded-[var(--radius-md)]">
          <template #icon><BulbOutlined /></template>
          <span>知识</span>
        </a-menu-item>
        <a-menu-item key="settings" class="!flex !items-center !rounded-[var(--radius-md)]">
          <template #icon><SettingOutlined /></template>
          <span>设置</span>
        </a-menu-item>
      </a-menu>
    </aside>

    <!-- MAIN CONTENT AREA -->
    <div class="flex flex-col transition-all duration-200 ease-out h-screen"
         :style="{
           marginLeft: '50px',
         }">
      <!-- Router View -->
      <main class="flex-1 min-h-0 flex flex-col overflow-y-auto" style="background: var(--background);">
        <router-view />
      </main>
    </div>

    <!-- SVG Icon Sprite -->
    <svg style="display:none" xmlns="http://www.w3.org/2000/svg">
      <!-- kanban -->
      <symbol id="icon-kanban" viewBox="0 0 24 24">
        <path d="M6 5v14M10 5v14M14 5v14M18 5v14"/>
        <rect x="3" y="3" width="18" height="18" rx="2"/>
      </symbol>
      <!-- book-open -->
      <symbol id="icon-book-open" viewBox="0 0 24 24">
        <path d="M12 7v14M8 21a5 5 0 0 0-4-2H2V5h2a5 5 0 0 1 4 2l4 3V7l-4-3M16 21a5 5 0 0 1 4-2h2V5h-2a5 5 0 0 0-4 2l-4 3v7l4-3"/>
      </symbol>
      <!-- brain -->
      <symbol id="icon-brain" viewBox="0 0 24 24">
        <path d="M12 4a4 4 0 0 1 3.5 2.1A4 4 0 0 1 19 8.5c0 .6-.1 1.2-.3 1.7A4 4 0 0 1 22 14c0 2.2-1.8 4-4 4h-2v2a2 2 0 0 1-4 0v-2H6a4 4 0 0 1 0-8c0-.6.1-1.2.3-1.7A4 4 0 0 1 8.5 6.1 4 4 0 0 1 12 4z"/>
        <path d="M12 4v7M8 8v2M16 8v2"/>
      </symbol>
      <!-- settings -->
      <symbol id="icon-settings" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="3"/>
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1.08 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
      </symbol>
    </svg>
  </div>
  </a-config-provider>
</template>

<style>
/* Ensure the body takes full height */
body, #app {
  margin: 0;
  padding: 0;
  height: 100vh;
  overflow: hidden;
}
</style>

<style>
/* ======== Sidebar a-menu overrides ======== */
/* 使用主题配置控制颜色，这里仅处理布局细节 */
.ant-menu-inline.ant-menu-root {
  border-inline-end: none !important;
}
.ant-menu-inline-collapsed {
  width: 56px !important;
}
</style>
