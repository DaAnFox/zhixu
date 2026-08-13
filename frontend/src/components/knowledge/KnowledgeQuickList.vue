<script setup lang="ts">
import { ref } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import { PushpinOutlined, DownOutlined, FileOutlined } from '@ant-design/icons-vue'

const store = useKnowledgeStore()
const collapsed = ref(false)
const menuVisible = ref(false)
const menuPos = ref({x: 0, y: 0})
const menuItem = ref<any>(null)

function openMenu(e: MouseEvent, item: any) {
  e.preventDefault()
  e.stopPropagation()
  menuItem.value = item
  menuPos.value = {x: e.clientX, y: e.clientY}
  menuVisible.value = true
  const close = () => {
    menuVisible.value = false
    document.removeEventListener('click', close)
    document.removeEventListener('contextmenu', close)
  }
  document.addEventListener('click', close)
  document.addEventListener('contextmenu', close)
}

function locate(item: any) {
  const doc = store.documents.find(d => d.id === item.docId)
  if (!doc) {
    void store.removeQuickAccess(item.docId)
    return
  }
  const cat = findCategory(doc.categoryId)
  let cur: any = cat
  while (cur) {
    store.state.expandedIds.add(cur.id)
    cur = findCategory(cur.parentId)
  }
  store.state.selectedId = doc.id
  document.dispatchEvent(new CustomEvent('knowledge:locate-doc', {detail: doc}))
}

function findCategory(id: string | null): any {
  if (!id) return null
  const walk = (nodes: any[]): any => {
    for (const n of nodes) {
      if (n.id === id) return n
      const hit = walk(n.children || [])
      if (hit) return hit
    }
    return null
  }
  return walk(store.treeData)
}

function removeItem() {
  if (menuItem.value) void store.removeQuickAccess(menuItem.value.docId)
  menuVisible.value = false
}
</script>

<template>
  <div v-if="store.quickByBook[store.currentBook].length" class="quick-group" :class="{collapsed}">
    <div class="quick-header" @click="collapsed = !collapsed">
      <DownOutlined class="quick-chevron" />
      <PushpinOutlined class="quick-icon" />
      <span>快捷访问</span>
    </div>
    <div v-if="!collapsed" class="quick-list">
      <div
        v-for="item in store.quickByBook[store.currentBook]"
        :key="item.docId"
        class="quick-row"
        @click="locate(item)"
        @contextmenu="openMenu($event, item)"
      >
        <FileOutlined class="quick-doc-icon" />
        <span class="quick-label">{{ item.docTitle }}</span>
      </div>
    </div>
    <div v-if="menuVisible" class="quick-menu" :style="{left: menuPos.x + 'px', top: menuPos.y + 'px'}" @click.stop>
      <div class="quick-menu-item" @click="removeItem"><PushpinOutlined /> 移除快捷访问</div>
    </div>
  </div>
</template>

<style scoped>
.quick-group { flex-shrink: 0; padding: 0 8px 4px; }
.quick-header {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 4px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2);
  cursor: pointer;
  user-select: none;
}
.quick-header:hover { background: var(--surface-2); color: var(--ink); }
.quick-chevron { font-size: 11px; transition: transform 120ms ease; }
.collapsed .quick-chevron { transform: rotate(-90deg); }
.quick-icon { font-size: 13px; }
.quick-list { display: flex; flex-direction: column; gap: 1px; }
.quick-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px 3px 24px;
  border-radius: var(--radius-sm);
  font-size: 12.5px;
  color: var(--ink);
  cursor: pointer;
  user-select: none;
}
.quick-row:hover { background: var(--surface-2); }
.quick-doc-icon { color: var(--ink-3); font-size: 13px; }
.quick-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.quick-menu {
  position: fixed;
  z-index: 100;
  min-width: 140px;
  background: var(--popover);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 6px;
}
.quick-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 13px;
  cursor: pointer;
}
.quick-menu-item:hover { background: var(--surface-2); }
</style>
