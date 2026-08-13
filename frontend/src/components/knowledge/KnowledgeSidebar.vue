<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useKnowledgeStore, BOOKS } from '../../stores/knowledge'
import {
  SearchOutlined,
  FolderAddOutlined,
  FileAddOutlined,
  SortAscendingOutlined,
  DeleteOutlined,
  InboxOutlined,
  EditOutlined,
  FolderOutlined,
  PushpinOutlined,
} from '@ant-design/icons-vue'
import KnowledgeTree from './KnowledgeTree.vue'
import KnowledgeQuickList from './KnowledgeQuickList.vue'

const props = defineProps<{activeBin: 'trash' | 'archive' | null}>()
const emit = defineEmits<{
  (e: 'select-doc', doc: any): void
  (e: 'select-category', node: any): void
  (e: 'new-category'): void
  (e: 'new-doc'): void
  (e: 'open-trash'): void
  (e: 'open-archive'): void
}>()

const store = useKnowledgeStore()

const searchInputRef = ref<HTMLInputElement | null>(null)
const sortMode = computed({
  get: () => store.state.sortMode,
  set: v => { store.state.sortMode = v },
})
const searchText = computed({
  get: () => store.state.searchText,
  set: v => { store.state.searchText = v },
})

const contextMenu = ref<{visible: boolean; x: number; y: number; node: any}>({visible: false, x: 0, y: 0, node: null})
const contextMenuEl = ref<HTMLElement | null>(null)
const moveModalVisible = ref(false)
const moveTarget = ref<any>(null)
const moveTargetId = ref('')

const dragSource = ref<any>(null)
const dropHint = ref<{id: string; zone: 'before' | 'inside' | 'after'} | null>(null)

const categoryTreeData = computed(() => {
  function toTree(node: any): any {
    return {title: node.name, key: node.id, children: (node.children || []).map(toTree)}
  }
  return store.treeData.map(toTree)
})

/** 当前可见节点扁平列表(用于键盘上下导航) */
const visibleNodes = computed(() => {
  const out: any[] = []
  const walk = (nodes: any[]) => {
    for (const n of nodes) {
      out.push(n)
      if (n.type === 'category' && store.state.expandedIds.has(n.id)) {
        for (const d of n.docs || []) out.push(d)
        walk(n.children || [])
      }
    }
  }
  walk(store.filteredTreeData)
  return out
})

function switchBook(book: any) {
  if (book === store.currentBook) return
  commitCurrentEdit()
  store.setBook(book)
  void store.loadBook(book)
}

function toggleSort() {
  sortMode.value = sortMode.value === 'default' ? 'name' : 'default'
}

function focusSearch() {
  searchInputRef.value?.focus()
  searchInputRef.value?.select()
}

function handleGlobalKey(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    focusSearch()
  }
}

function handleTreeKeydown(e: KeyboardEvent) {
  const nodes = visibleNodes.value
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (nodes.length === 0) return
    e.preventDefault()
    const curIdx = nodes.findIndex(n => n.id === store.state.selectedId)
    let next: any
    if (curIdx === -1) {
      next = e.key === 'ArrowDown' ? nodes[0] : nodes[nodes.length - 1]
    } else if (e.key === 'ArrowDown') {
      next = nodes[Math.min(curIdx + 1, nodes.length - 1)]
    } else {
      next = nodes[Math.max(curIdx - 1, 0)]
    }
    store.state.selectedId = next.id
    document.querySelector(`.tree-row[data-node-id="${next.id}"]`)?.scrollIntoView({block: 'nearest'})
  } else if (e.key === 'Enter') {
    const el = document.querySelector('.knowledge-sidebar .tree-row [data-node-id]') as HTMLElement | null
    el?.click()
  } else if (e.key === 'Escape') {
    focusSearch()
  }
}

function findNode(id: string | null): any {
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

function commitCurrentEdit() {
  const id = store.editingId
  if (!id) return
  const node = findNode(id)
  if (!node) {
    store.editingId = null
    return
  }
  // 输入框 blur 会触发 commit-edit 事件;此处直接清状态,交由事件链路处理
  const input = document.querySelector(`.tree-input[data-edit-id="${id}"]`) as HTMLInputElement | null
  if (input) input.blur()
  else store.editingId = null
}

function openContextMenu(e: MouseEvent, node: any) {
  e.preventDefault()
  e.stopPropagation()
  commitCurrentEdit()
  store.state.selectedId = node.id
  contextMenu.value = {visible: true, x: e.clientX, y: e.clientY, node}
  nextTick(() => {
    const el = contextMenuEl.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    let {x, y} = contextMenu.value
    if (x + rect.width > window.innerWidth) x = window.innerWidth - rect.width - 8
    if (y + rect.height > window.innerHeight) y = window.innerHeight - rect.height - 8
    if (x < 8) x = 8
    if (y < 8) y = 8
    contextMenu.value.x = x
    contextMenu.value.y = y
  })
  const close = () => {
    contextMenu.value.visible = false
    document.removeEventListener('click', close)
    document.removeEventListener('contextmenu', close)
  }
  document.addEventListener('click', close)
  document.addEventListener('contextmenu', close)
}

async function handleMenuAction(action: string) {
  const node = contextMenu.value.node
  contextMenu.value.visible = false
  if (!node) return
  try {
    if (action === 'newSibling') {
      const cat = await store.addCategory('', node.parentId)
      store.editingId = cat.id
    } else if (action === 'newChild') {
      const cat = await store.addCategory('', node.id)
      store.state.expandedIds.add(node.id)
      store.editingId = cat.id
    } else if (action === 'newDoc') {
      const doc = await store.addDocument(node.id, '')
      store.state.expandedIds.add(node.id)
      store.editingId = doc.id
    } else if (action === 'rename') {
      store.editingId = node.id
    } else if (action === 'archive') {
      await store.archiveItems([node.id], true)
    } else if (action === 'delete') {
      if (node.type === 'category') await store.deleteCategory(node.id)
      else await store.deleteDocument(node.id)
    } else if (action === 'moveDoc') {
      moveTarget.value = node
      moveTargetId.value = ''
      moveModalVisible.value = true
    } else if (action === 'toggleQuick') {
      const isQuick = store.quickByBook[store.currentBook].some(q => q.docId === node.id)
      if (isQuick) await store.removeQuickAccess(node.id)
      else await store.addQuickAccess(node.id)
    }
  } catch (err) {
    console.error('菜单操作失败:', err)
    alert('操作失败: ' + (err instanceof Error ? err.message : String(err)))
  }
}

async function commitEdit(node: any, name: string) {
  store.editingId = null
  const trimmed = name.trim()
  if (!trimmed) {
    if (store.draftIds.has(node.id)) {
      if (node.type === 'category') await store.deleteCategory(node.id)
      else await store.deleteDocument(node.id)
    }
    return
  }
  if (node.type === 'category') await store.renameCategory(node.id, trimmed)
  else await store.saveDocument(node.id, {title: trimmed})
}

function cancelEdit(node: any) {
  store.editingId = null
  if (store.draftIds.has(node.id)) {
    if (node.type === 'category') void store.deleteCategory(node.id)
    else void store.deleteDocument(node.id)
  }
}

function confirmMove() {
  if (!moveTarget.value || !moveTargetId.value) return
  void store.moveDocument(moveTarget.value.id, moveTargetId.value)
  moveModalVisible.value = false
}

function handleDragStart(node: any) {
  if (store.editingId) return
  dragSource.value = node
  store.draggingId = node.id
}

function handleDragOver(e: DragEvent, node: any) {
  if (!dragSource.value || dragSource.value.id === node.id) return
  e.preventDefault()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const y = e.clientY - rect.top
  let z: 'before' | 'inside' | 'after'
  if (node.type === 'category') {
    const third = rect.height / 3
    z = y < third ? 'before' : y > third * 2 ? 'after' : 'inside'
  } else {
    z = y < rect.height / 2 ? 'before' : 'after'
  }
  dropHint.value = {id: node.id, zone: z}
}

function isDescendant(ancestor: any, node: any): boolean {
  let cur: any = node
  while (cur?.parentId) {
    if (cur.parentId === ancestor.id) return true
    cur = findNode(cur.parentId)
  }
  return false
}

function computeSiblingOrder(parentId: string): string[] {
  const parent = parentId ? findNode(parentId) : null
  const siblings = parent ? parent.children : store.treeData
  const src = dragSource.value
  if (!src) return siblings.map((n: any) => n.id)
  const ids = siblings.map((n: any) => n.id).filter((id: string) => id !== src.id)
  const hint = dropHint.value
  const targetIdx = hint ? ids.indexOf(hint.id) : -1
  if (hint && targetIdx > -1) {
    if (hint.zone === 'before') ids.splice(targetIdx, 0, src.id)
    else ids.splice(targetIdx + 1, 0, src.id)
  } else {
    ids.push(src.id)
  }
  return ids
}

function handleDrop(e: DragEvent, node: any) {
  e.preventDefault()
  const src = dragSource.value
  const hint = dropHint.value
  dragSource.value = null
  store.draggingId = null
  dropHint.value = null
  if (!src || src.id === node.id) return
  const zone = hint?.zone || 'after'
  if (zone === 'inside' && node.type === 'category') {
    if (src.type === 'doc') {
      void store.moveDocument(src.id, node.id)
    } else if (!isDescendant(node, src)) {
      void store.moveCategory(src.id, node.id)
    }
    return
  }
  if (src.type === 'doc') {
    const parentId = node.parentId || ''
    const ids = computeSiblingOrder(parentId)
    void store.reorderDocuments(node.categoryId, ids)
  } else {
    const parentId = node.parentId || ''
    void store.moveCategory(src.id, parentId || null).then(() => {
      void store.reorder({parentId, categoryId: '', ids: computeSiblingOrder(parentId)})
    })
  }
}

function handleDragEnd() {
  dragSource.value = null
  store.draggingId = null
  dropHint.value = null
}

function handleLocate(e: Event) {
  const doc = (e as CustomEvent).detail
  if (doc) emit('select-doc', doc)
}

onMounted(() => {
  document.addEventListener('keydown', handleGlobalKey)
  document.addEventListener('knowledge:locate-doc', handleLocate)
})
onUnmounted(() => {
  document.removeEventListener('keydown', handleGlobalKey)
  document.removeEventListener('knowledge:locate-doc', handleLocate)
})
</script>

<template>
  <aside class="knowledge-sidebar" aria-label="知识目录">
    <div class="book-tabs">
      <button
        v-for="b in BOOKS" :key="b.key"
        class="book-tab" :class="{active: store.currentBook === b.key}"
        @click="switchBook(b.key)"
      >
        <span>{{ b.label }}</span>
      </button>
    </div>

    <div class="search-row">
      <div class="search-box">
        <SearchOutlined class="search-icon" />
        <input
          ref="searchInputRef"
          v-model="searchText"
          class="search-input"
          placeholder="搜索目录或文档..."
        />
        <span v-if="!searchText" class="search-kbd">Ctrl K</span>
        <button
          class="sort-btn"
          :class="{active: sortMode === 'name'}"
          :title="sortMode === 'default' ? '排序：默认顺序' : '排序：按名称'"
          @click="toggleSort"
        >
          <SortAscendingOutlined class="icon-sm" />
        </button>
      </div>
    </div>

    <div class="new-row">
      <button class="new-btn" @click="emit('new-category')">
        <FolderAddOutlined class="icon-sm" /> 新建分类
      </button>
      <button class="new-btn primary" @click="emit('new-doc')">
        <FileAddOutlined class="icon-sm" /> 新建文档
      </button>
    </div>

    <KnowledgeQuickList />

    <div class="tree-scroll" tabindex="0" aria-label="知识目录树" @keydown="handleTreeKeydown">
      <KnowledgeTree
        :nodes="store.filteredTreeData"
        :level="1"
        :drop-hint="dropHint"
        @select-doc="doc => emit('select-doc', doc)"
        @select-category="node => emit('select-category', node)"
        @context-menu="openContextMenu"
        @commit-edit="commitEdit"
        @cancel-edit="cancelEdit"
        @drag-start="handleDragStart"
        @drag-over="handleDragOver"
        @drag-drop="handleDrop"
        @drag-end="handleDragEnd"
      />
    </div>

    <div class="bottom-actions">
      <button class="bottom-row" :class="{selected: activeBin === 'trash'}" @click="emit('open-trash')">
        <DeleteOutlined class="tree-icon" />
        <span>回收站</span>
        <span class="badge" :class="{warn: store.summary.trashCount > 0}">{{ store.summary.trashCount }}</span>
      </button>
      <button class="bottom-row" :class="{selected: activeBin === 'archive'}" @click="emit('open-archive')">
        <InboxOutlined class="tree-icon" />
        <span>已归档</span>
        <span class="badge">{{ store.summary.archiveCount }}</span>
      </button>
    </div>

    <div
      v-if="contextMenu.visible"
      ref="contextMenuEl"
      class="context-menu"
      :style="{left: contextMenu.x + 'px', top: contextMenu.y + 'px'}"
    >
      <template v-if="contextMenu.node?.type === 'category'">
        <div class="context-item" @click="handleMenuAction('newSibling')"><FolderAddOutlined /> 新增同级目录</div>
        <div class="context-item" @click="handleMenuAction('newChild')"><FolderAddOutlined /> 新增子级目录</div>
        <div class="context-item" @click="handleMenuAction('newDoc')"><FileAddOutlined /> 新增文档</div>
        <div class="context-item" @click="handleMenuAction('rename')"><EditOutlined /> 重命名</div>
        <div class="context-item" @click="handleMenuAction('archive')"><InboxOutlined /> 归档</div>
        <div class="context-item danger" @click="handleMenuAction('delete')"><DeleteOutlined /> 删除</div>
      </template>
      <template v-else-if="contextMenu.node">
        <div class="context-item" @click="handleMenuAction('rename')"><EditOutlined /> 重命名</div>
        <div class="context-item" @click="handleMenuAction('moveDoc')"><FolderOutlined /> 移动到...</div>
        <div class="context-item" @click="handleMenuAction('toggleQuick')">
          <PushpinOutlined />
          {{ store.quickByBook[store.currentBook].some(q => q.docId === contextMenu.node.id) ? '取消快捷访问' : '添加快捷访问' }}
        </div>
        <div class="context-item danger" @click="handleMenuAction('delete')"><DeleteOutlined /> 删除</div>
      </template>
    </div>

    <a-modal v-model:open="moveModalVisible" title="移动到" :footer="null" width="320px" wrap-class-name="zhixu-modal">
      <a-tree
        v-if="moveTarget"
        :tree-data="categoryTreeData"
        :default-expand-all="true"
        @select="(keys: any[]) => { if (keys.length) moveTargetId = keys[0] as string }"
      />
      <div class="modal-actions">
        <a-button @click="moveModalVisible = false">取消</a-button>
        <a-button type="primary" :disabled="!moveTargetId" @click="confirmMove">移动</a-button>
      </div>
    </a-modal>
  </aside>
</template>

<style scoped>
.knowledge-sidebar {
  width: 260px;
  flex-shrink: 0;
  background: var(--card);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.book-tabs {
  display: flex;
  padding: 8px 12px 0;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}
.book-tab {
  flex: 1;
  height: 34px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: color 140ms ease, border-color 140ms ease;
}
.book-tab:hover { color: var(--ink); background: var(--surface-2); }
.book-tab.active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
.search-row { padding: 12px; flex-shrink: 0; }
.search-box {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  transition: box-shadow 140ms ease;
}
.search-box:focus-within { box-shadow: 0 0 0 2px rgba(79, 109, 247, 0.18); }
.search-icon { color: var(--ink-2); font-size: 14px; flex-shrink: 0; }
.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  font-size: 13px;
  color: var(--ink);
}
.search-kbd {
  font-size: 10px;
  color: var(--ink-2);
  border: 1px solid var(--line);
  background: var(--card);
  border-radius: var(--radius-sm);
  padding: 0 4px;
  line-height: 16px;
  flex-shrink: 0;
}
.search-box:focus-within .search-kbd { display: none; }
.sort-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--ink-2);
  border-radius: var(--radius-sm);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 140ms ease, color 140ms ease;
}
.sort-btn:hover { background: var(--line); color: var(--ink); }
.sort-btn.active { color: var(--brand); background: rgba(79, 109, 247, 0.12); }
.new-row { display: flex; gap: 8px; padding: 0 12px 12px; flex-shrink: 0; }
.new-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 6px 8px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--surface-2);
  color: var(--ink);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 140ms ease, filter 140ms ease;
}
.new-btn:hover { background: var(--line); }
.new-btn.primary { background: var(--brand); color: var(--brand-ink); }
.new-btn.primary:hover { filter: brightness(0.92); }
.tree-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 0 8px 8px; }
.bottom-actions {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 8px 8px;
  border-top: 1px solid var(--border);
}
.bottom-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 6px 8px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-2);
  font-size: 13px;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.bottom-row:hover { color: var(--ink); background: var(--surface-2); }
.bottom-row.selected { color: var(--brand); background: rgba(79, 109, 247, 0.10); }
.bottom-row .tree-icon { font-size: 15px; }
.badge {
  margin-left: auto;
  font-size: 10px;
  color: var(--ink-2);
  background: var(--surface-2);
  border-radius: var(--radius-full);
  padding: 1px 6px;
}
.badge.warn { background: rgba(220, 38, 38, 0.12); color: var(--state-error); }
.context-menu {
  position: fixed;
  z-index: 100;
  min-width: 160px;
  background: var(--popover);
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 6px;
}
.context-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  font-size: 13px;
  color: var(--ink);
  cursor: pointer;
}
.context-item:hover { background: var(--surface-2); }
.context-item.danger { color: var(--state-error); }
.context-item.danger:hover { background: rgba(220, 38, 38, 0.08); }
</style>
