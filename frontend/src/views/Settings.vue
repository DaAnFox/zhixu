<script lang="ts" setup>
import {useAppStore} from '../stores/app'

const store = useAppStore()
</script>

<template>
  <div class="p-6" style="max-width: 640px;">
    <!-- Sidebar -->
    <div class="pb-5 mb-5" style="border-bottom: 1px solid var(--border);">
      <h2 class="text-h2 mb-4">外观设置</h2>

      <div class="mb-4">
        <p class="text-body font-medium mb-2">侧边栏显示模式</p>
        <div class="flex gap-3">
          <a-button
            :type="!store.sidebarCollapsed ? 'primary' : 'default'"
            ghost
            @click="store.setSidebarCollapsed(false)"
          >
            <template #icon>
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>
            </template>
            展开
          </a-button>
          <a-button
            :type="store.sidebarCollapsed ? 'primary' : 'default'"
            ghost
            @click="store.setSidebarCollapsed(true)"
          >
            <template #icon>
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="9" y1="9" x2="21" y2="9"/></svg>
            </template>
            仅图标
          </a-button>
        </div>
        <a-typography-text type="secondary" class="block mt-1 text-caption">切换后侧边栏将仅显示图标，节省屏幕空间</a-typography-text>
      </div>
    </div>

    <!-- Data Management -->
    <div class="py-5 mb-5" style="border-bottom: 1px solid var(--border);">
      <h2 class="text-h2 mb-4">数据管理</h2>
      <div class="mb-3">
        <p class="text-body font-medium mb-1">数据存储位置</p>
        <a-typography-text code class="text-sm" style="color: var(--muted-foreground);">./data/</a-typography-text>
        <a-typography-text type="secondary" class="block text-caption">exe 文件同级目录下的 data 文件夹</a-typography-text>
      </div>
      <a-button ghost>导出全部数据</a-button>
    </div>

    <!-- About -->
    <div class="py-5">
      <h2 class="text-h2">知序</h2>
      <a-typography-text type="secondary" class="block text-caption">v0.1.0</a-typography-text>
      <a-typography-text type="secondary" class="block text-caption">一款面向个人的资源管理工具</a-typography-text>
    </div>
  </div>
</template>
