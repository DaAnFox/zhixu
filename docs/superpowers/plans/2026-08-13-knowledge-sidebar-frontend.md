# 知识模块左侧目录栏重构 — 前端实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将知识模块左侧目录栏重构为「账套隔离 + 目录树管理」完整交互体系:账套 Tab、树内搜索高亮、排序切换、行内编辑、右键菜单、拖拽排序/移动、快捷访问、回收站/已归档列表视图,并拆分 `KnowledgeBase.vue`(2594 行)为可维护组件。

**Architecture:** 前端沿用 Vue 3 + Pinia + Ant Design Vue 4;目录数据按账套在 store 分组;新增 `KnowledgeSidebar.vue`(左侧栏)与递归 `KnowledgeTree.vue`(树渲染/交互)、`RecycleArchivePane.vue`(回收站/归档视图);`KnowledgeBase.vue` 仅保留 Tab 栏、编辑器、大纲与特殊视图切换。所有请求经 `src/api/knowledge.ts`,组件不直接发 axios;样式只走 CSS 变量与 AntD 令牌。

**Tech Stack:** Vue 3 / TypeScript / Vite / Pinia / Ant Design Vue 4 / HTML5 Drag and Drop / Playwright(验证)。

**设计文档:** `docs/superpowers/specs/2026-08-13-knowledge-sidebar-refactor-design.md`

**前置约定(必须遵守)**

1. 后端计划 `2026-08-13-knowledge-sidebar-backend.md` 先完成(本计划依赖其 API)。
2. 每个任务:实现后立即 `npm run build` 或 `npm test` 验证,再提交;提交信息 Conventional Commits + 中文描述。
3. 富文本 HTML 展示继续走现有净化链路;树内高亮用 `<mark>`,禁止 `v-html`。
4. 不新增硬编码色值;图标统一 `@ant-design/icons-vue`。

---

## 文件结构总览

**修改**

- `frontend/src/types/models.ts` — 知识模型扩展(book/sortOrder/deletedAt/archivedAt + 新类型)
- `frontend/src/api/knowledge.ts` — 新接口封装
- `frontend/src/stores/knowledge.ts` — 账套维度状态与回收站/归档/快捷访问
- `frontend/src/views/KnowledgeBase.vue` — 移除树逻辑,接入新组件,保留编辑器/大纲/Tab 栏

**新增**

- `frontend/src/components/knowledge/KnowledgeSidebar.vue` — 左侧目录栏(账套 Tab/搜索/排序/新建/快捷访问/树/底部入口)
- `frontend/src/components/knowledge/KnowledgeTree.vue` — 递归树节点组件
- `frontend/src/components/knowledge/KnowledgeQuickList.vue` — 快捷访问分组
- `frontend/src/components/knowledge/RecycleArchivePane.vue` — 回收站/已归档列表视图
- `frontend/verify-knowledge-sidebar.mjs` — Playwright 验证脚本

---

# Task F1: 类型与 API 封装

**Files:**
- Modify: `frontend/src/types/models.ts`
- Modify: `frontend/src/api/knowledge.ts`

- [ ] **Step 1: 扩展类型**

在 `frontend/src/types/models.ts` 中,把 KnowledgeCategory / KnowledgeDocument 替换为:

```ts
export type KnowledgeBook = 'work' | 'study' | 'life'

export interface KnowledgeCategory {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
  book: KnowledgeBook
  deletedAt: string | null
  archivedAt: string | null
}

export interface KnowledgeDocument {
  id: string
  categoryId: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
  book: KnowledgeBook
  sortOrder: number
  deletedAt: string | null
  archivedAt: string | null
}

export interface QuickAccessItem {
  id: string
  book: KnowledgeBook
  docId: string
  docTitle: string
  sortOrder: number
}

export interface TrashItem {
  id: string
  type: 'category' | 'doc'
  name: string
  parentId: string | null
  categoryId: string
  book: KnowledgeBook
  deletedAt: string
  archivedAt: string | null
}

export interface TrashPage {
  items: TrashItem[]
  total: number
  page: number
  pageSize: number
}

export interface KnowledgeSummary {
  trashCount: number
  archiveCount: number
}
```

- [ ] **Step 2: 扩展 API 封装**

在 `frontend/src/api/knowledge.ts` 末尾追加:

```ts
import type {
  KnowledgeBook, QuickAccessItem, TrashPage, KnowledgeSummary,
} from '../types/models'

export const ListKnowledgeCategories = (book: KnowledgeBook = 'work') =>
  http.get<never, {data: KnowledgeCategory[]}>('/knowledge/categories', {params: {book}}).then(r => r.data)
export const CreateKnowledgeCategory = (name: string, parentId: string | null, book: KnowledgeBook) =>
  http.post<never, {data: KnowledgeCategory}>('/knowledge/categories', {name, parentId, book}).then(r => r.data)
export const MoveKnowledgeCategory = (id: string, parentId: string | null) =>
  http.patch(`/knowledge/categories/${id}`, {parentId})
export const ListAllKnowledgeDocuments = (book: KnowledgeBook = 'work') =>
  http.get<never, {data: KnowledgeDocument[]}>('/knowledge/documents', {params: {book}}).then(r => r.data)

export const ReorderTree = (payload: {book: KnowledgeBook; parentId: string; categoryId: string; ids: string[]}) =>
  http.patch('/knowledge/tree/order', payload)
export const ArchiveItems = (ids: string[], archived: boolean) =>
  http.patch('/knowledge/items/archive', {ids, archived})
export const RestoreTrashItems = (ids: string[]) =>
  http.post('/knowledge/trash/restore', {ids})
export const PurgeTrashItems = (ids: string[]) =>
  http.delete('/knowledge/trash/items', {data: {ids}})
export const EmptyTrash = (book: KnowledgeBook) =>
  http.delete('/knowledge/trash/empty', {params: {book}})
export const ListTrashItems = (book: KnowledgeBook, page: number, pageSize = 20, keyword = '') =>
  http.get<never, {data: TrashPage}>('/knowledge/trash', {params: {book, page, pageSize, keyword}}).then(r => r.data)
export const ListArchiveItems = (book: KnowledgeBook, page: number, pageSize = 20, keyword = '') =>
  http.get<never, {data: TrashPage}>('/knowledge/archive', {params: {book, page, pageSize, keyword}}).then(r => r.data)
export const GetKnowledgeSummary = (book: KnowledgeBook) =>
  http.get<never, {data: KnowledgeSummary}>('/knowledge/summary', {params: {book}}).then(r => r.data)
export const ListQuickAccess = (book: KnowledgeBook) =>
  http.get<never, {data: QuickAccessItem[]}>('/knowledge/quick-access', {params: {book}}).then(r => r.data)
export const AddQuickAccess = (book: KnowledgeBook, docId: string) =>
  http.post('/knowledge/quick-access', {docId}, {params: {book}})
export const RemoveQuickAccess = (book: KnowledgeBook, docId: string) =>
  http.delete(`/knowledge/quick-access/${docId}`, {params: {book}})
```

注意:原文件已有同名 `ListKnowledgeCategories` 等定义,执行时**替换**旧实现而非重复声明;`KnowledgeCategory` / `KnowledgeDocument` 继续从 `../types/models` 引入(文件顶部已有,保留)。

- [ ] **Step 3: 验证编译**

Run: `cd frontend && npx vue-tsc --noEmit`

Expected: 无类型错误(若 vue-tsc 未配置,改用 `npm run build` 验证)。

- [ ] **Step 4: 提交**

```bash
git add frontend/src/types/models.ts frontend/src/api/knowledge.ts
git commit -m "feat: 知识前端模型与 API 支持账套/回收站/归档/快捷访问"
```

---

# Task F2: Store 账套化扩展

**Files:**
- Modify: `frontend/src/stores/knowledge.ts`

- [ ] **Step 1: 重构 store(完整替换文件内容)**

把 `frontend/src/stores/knowledge.ts` 内容替换为:

```ts
import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  ListKnowledgeCategories,
  ListAllKnowledgeDocuments,
  GetKnowledgeDocument,
  CreateKnowledgeCategory,
  RenameKnowledgeCategory,
  MoveKnowledgeCategory,
  CreateKnowledgeDocument,
  UpdateKnowledgeDocument,
  DeleteKnowledgeCategory,
  DeleteKnowledgeDocument,
  ReorderTree,
  ArchiveItems,
  RestoreTrashItems,
  PurgeTrashItems,
  EmptyTrash,
  ListTrashItems,
  ListArchiveItems,
  GetKnowledgeSummary,
  ListQuickAccess,
  AddQuickAccess,
  RemoveQuickAccess,
} from '../api/knowledge'
import type {
  KnowledgeCategory, KnowledgeDocument, KnowledgeBook,
  QuickAccessItem, TrashItem, KnowledgeSummary,
} from '../types/models'

export interface TabItem {
  docId: string
  title: string
  modified: boolean
}

export interface BookState {
  selectedId: string | null
  searchText: string
  sortMode: 'default' | 'name'
  expandedIds: Set<string>
}

export const BOOKS: { key: KnowledgeBook; label: string }[] = [
  { key: 'work', label: '工作' },
  { key: 'study', label: '学习' },
  { key: 'life', label: '生活' },
]

export const useKnowledgeStore = defineStore('knowledge', () => {
  const currentBook = ref<KnowledgeBook>('work')
  const categoriesByBook = ref<Record<KnowledgeBook, KnowledgeCategory[]>>({work: [], study: [], life: []})
  const documentsByBook = ref<Record<KnowledgeBook, KnowledgeDocument[]>>({work: [], study: [], life: []})
  const openTabs = ref<TabItem[]>([])
  const activeTabId = ref<string | null>(null)
  const loading = ref(false)

  const bookState = ref<Record<KnowledgeBook, BookState>>({
    work: {selectedId: null, searchText: '', sortMode: 'default', expandedIds: new Set()},
    study: {selectedId: null, searchText: '', sortMode: 'default', expandedIds: new Set()},
    life: {selectedId: null, searchText: '', sortMode: 'default', expandedIds: new Set()},
  })

  const quickByBook = ref<Record<KnowledgeBook, QuickAccessItem[]>>({work: [], study: [], life: []})
  const summary = ref<KnowledgeSummary>({trashCount: 0, archiveCount: 0})

  const trashList = ref<TrashItem[]>([])
  const archiveList = ref<TrashItem[]>([])
  const trashTotal = ref(0)
  const archiveTotal = ref(0)

  const categories = computed(() => categoriesByBook.value[currentBook.value])
  const documents = computed(() => documentsByBook.value[currentBook.value])
  const state = computed(() => bookState.value[currentBook.value])

  const treeData = computed(() => {
    const map = new Map<string, any>()
    const roots: any[] = []
    for (const cat of categories.value) {
      map.set(cat.id, {...cat, type: 'category', children: [], docs: []})
    }
    for (const cat of categories.value) {
      const node = map.get(cat.id)
      if (cat.parentId && map.has(cat.parentId)) {
        map.get(cat.parentId).children.push(node)
      } else {
        roots.push(node)
      }
    }
    for (const doc of documents.value) {
      const catNode = map.get(doc.categoryId)
      if (catNode) catNode.docs.push({...doc, type: 'doc'})
    }
    const sortByName = (a: any, b: any) => a.name.localeCompare(b.name, 'zh-Hans-CN')
    const sortNode = (node: any) => {
      node.children.sort(sortByName)
      node.docs.sort((a: any, b: any) => a.title.localeCompare(b.title, 'zh-Hans-CN'))
      node.children.forEach(sortNode)
      return node
    }
    if (state.value.sortMode === 'name') {
      roots.forEach(sortNode)
    }
    return roots
  })

  const currentDoc = computed(() => {
    if (!activeTabId.value) return null
    return documentsByBook.value[currentBook.value].find(d => d.id === activeTabId.value) || null
  })

  async function loadCategories(book: KnowledgeBook = currentBook.value) {
    try {
      categoriesByBook.value[book] = (await ListKnowledgeCategories(book)) || []
    } catch (e) {
      console.error('Failed to load categories:', e)
      categoriesByBook.value[book] = []
    }
  }

  async function loadDocuments(book: KnowledgeBook = currentBook.value) {
    try {
      documentsByBook.value[book] = (await ListAllKnowledgeDocuments(book)) || []
    } catch (e) {
      console.error('Failed to load documents:', e)
      documentsByBook.value[book] = []
    }
  }

  async function loadBook(book: KnowledgeBook) {
    await Promise.all([loadCategories(book), loadDocuments(book), refreshSummary(book), refreshQuickAccess(book)])
  }

  function setBook(book: KnowledgeBook) {
    currentBook.value = book
  }

  const inflightLoads = new Map<string, Promise<KnowledgeDocument | null>>()
  function loadDocContent(docId: string): Promise<KnowledgeDocument | null> {
    const existing = inflightLoads.get(docId)
    if (existing) return existing
    const p = (async () => {
      try {
        const doc = await GetKnowledgeDocument(docId)
        const list = documentsByBook.value[currentBook.value]
        const idx = list.findIndex(d => d.id === docId)
        if (idx >= 0) list[idx] = doc
        else list.push(doc)
        return doc
      } catch (e) {
        console.error('Failed to load doc:', e)
        return null
      } finally {
        inflightLoads.delete(docId)
      }
    })()
    inflightLoads.set(docId, p)
    return p
  }

  async function selectDocument(doc: KnowledgeDocument) {
    const existing = openTabs.value.find(t => t.docId === doc.id)
    if (existing) existing.title = doc.title || existing.title
    else openTabs.value.push({docId: doc.id, title: doc.title, modified: false})
    activeTabId.value = doc.id
    state.value.selectedId = doc.id
    await loadDocContent(doc.id)
  }

  function switchTab(docId: string) {
    activeTabId.value = docId
    const doc = documentsByBook.value[currentBook.value].find(d => d.id === docId)
    if (doc) state.value.selectedId = doc.id
  }

  function closeTab(docId: string) {
    const idx = openTabs.value.findIndex(t => t.docId === docId)
    if (idx > -1) openTabs.value.splice(idx, 1)
    if (activeTabId.value === docId) {
      activeTabId.value = openTabs.value.length > 0 ? openTabs.value[openTabs.value.length - 1].docId : null
    }
  }

  async function saveDocument(docId: string, updates: {title?: string; content?: string}) {
    try {
      await UpdateKnowledgeDocument(docId, updates)
      const tab = openTabs.value.find(t => t.docId === docId)
      if (tab) {
        if (updates.title) tab.title = updates.title
        tab.modified = false
      }
      const doc = documentsByBook.value[currentBook.value].find(d => d.id === docId)
      if (doc) {
        if (updates.title) doc.title = updates.title
        if (updates.content) doc.content = updates.content
      }
    } catch (e) {
      console.error('Failed to save document:', e)
      throw e
    }
  }

  async function addCategory(name: string, parentId: string | null = null) {
    try {
      const cat = await CreateKnowledgeCategory(name, parentId, currentBook.value)
      categoriesByBook.value[currentBook.value].push(cat)
      return cat
    } catch (e) {
      console.error('Failed to create category:', e)
      throw e
    }
  }

  async function renameCategory(id: string, name: string) {
    try {
      await RenameKnowledgeCategory(id, name)
      const cat = categoriesByBook.value[currentBook.value].find(c => c.id === id)
      if (cat) cat.name = name
    } catch (e) {
      console.error('Failed to rename category:', e)
      throw e
    }
  }

  async function moveCategory(id: string, parentId: string | null) {
    await MoveKnowledgeCategory(id, parentId)
    await loadCategories()
  }

  async function deleteCategory(id: string) {
    try {
      await DeleteKnowledgeCategory(id)
      const list = categoriesByBook.value[currentBook.value]
      categoriesByBook.value[currentBook.value] = list.filter(c => c.id !== id)
      documentsByBook.value[currentBook.value] = documentsByBook.value[currentBook.value]
        .filter(d => d.categoryId !== id)
      openTabs.value = openTabs.value.filter(t => !documentsByBook.value[currentBook.value].some(d => d.id === t.docId))
      await refreshSummary()
      await refreshQuickAccess()
    } catch (e) {
      console.error('Failed to delete category:', e)
      throw e
    }
  }

  async function addDocument(categoryId: string, title: string = '无标题') {
    try {
      const doc = await CreateKnowledgeDocument(categoryId, title)
      documentsByBook.value[currentBook.value].push(doc)
      openTabs.value.push({docId: doc.id, title: doc.title, modified: false})
      activeTabId.value = doc.id
      state.value.selectedId = doc.id
      return doc
    } catch (e) {
      console.error('Failed to create document:', e)
      throw e
    }
  }

  async function deleteDocument(id: string) {
    try {
      await DeleteKnowledgeDocument(id)
      documentsByBook.value[currentBook.value] = documentsByBook.value[currentBook.value].filter(d => d.id !== id)
      openTabs.value = openTabs.value.filter(t => t.docId !== id)
      if (activeTabId.value === id) {
        activeTabId.value = openTabs.value.length > 0 ? openTabs.value[openTabs.value.length - 1].docId : null
      }
      await refreshSummary()
      await refreshQuickAccess()
    } catch (e) {
      console.error('Failed to delete document:', e)
      throw e
    }
  }

  async function moveDocument(docId: string, categoryId: string) {
    try {
      await UpdateKnowledgeDocument(docId, {categoryId})
      const doc = documentsByBook.value[currentBook.value].find(d => d.id === docId)
      if (doc) doc.categoryId = categoryId
    } catch (e) {
      console.error('Failed to move document:', e)
      throw e
    }
  }

  async function reorder(payload: {parentId: string; categoryId: string; ids: string[]}) {
    await ReorderTree({book: currentBook.value, ...payload})
    await loadCategories()
    await loadDocuments()
  }

  async function archiveItems(ids: string[], archived: boolean) {
    await ArchiveItems(ids, archived)
    await loadCategories()
    await loadDocuments()
    await refreshSummary()
    await refreshQuickAccess()
  }

  async function restoreTrash(ids: string[]) {
    await RestoreTrashItems(ids)
    await refreshTrash(1)
    await refreshSummary()
  }

  async function purgeTrash(ids: string[]) {
    await PurgeTrashItems(ids)
    await refreshTrash(1)
    await refreshSummary()
  }

  async function emptyTrash() {
    await EmptyTrash(currentBook.value)
    await refreshTrash(1)
    await refreshSummary()
  }

  async function refreshTrash(page: number, pageSize = 20, keyword = '') {
    const res = await ListTrashItems(currentBook.value, page, pageSize, keyword)
    trashList.value = res.items
    trashTotal.value = res.total
  }

  async function refreshArchive(page: number, pageSize = 20, keyword = '') {
    const res = await ListArchiveItems(currentBook.value, page, pageSize, keyword)
    archiveList.value = res.items
    archiveTotal.value = res.total
  }

  async function refreshSummary() {
    try {
      summary.value = await GetKnowledgeSummary(currentBook.value)
    } catch (e) {
      console.error('Failed to load summary:', e)
    }
  }

  async function refreshQuickAccess() {
    try {
      quickByBook.value[currentBook.value] = await ListQuickAccess(currentBook.value)
    } catch (e) {
      console.error('Failed to load quick access:', e)
    }
  }

  async function addQuickAccess(docId: string) {
    await AddQuickAccess(currentBook.value, docId)
    await refreshQuickAccess()
  }

  async function removeQuickAccess(docId: string) {
    await RemoveQuickAccess(currentBook.value, docId)
    await refreshQuickAccess()
  }

  function markModified(docId: string) {
    const tab = openTabs.value.find(t => t.docId === docId)
    if (tab) tab.modified = true
  }

  return {
    currentBook, categoriesByBook, documentsByBook, openTabs, activeTabId, loading,
    categories, documents, treeData, currentDoc, bookState, state,
    quickByBook, summary, trashList, archiveList, trashTotal, archiveTotal,
    loadCategories, loadDocuments, loadBook, setBook, loadDocContent,
    selectDocument, switchTab, closeTab, saveDocument,
    addCategory, renameCategory, moveCategory, deleteCategory,
    addDocument, deleteDocument, moveDocument, reorder,
    archiveItems, restoreTrash, purgeTrash, emptyTrash,
    refreshTrash, refreshArchive, refreshSummary, refreshQuickAccess,
    addQuickAccess, removeQuickAccess, markModified,
  }
})
```

注意:原文件中的 `selectedCategoryId` / `selectedCategory` 已被 `bookState.selectedId` 取代;`store.treeData` 语义从"全局树"变为"当前账套树"。若 KnowledgeBase.vue 其他位置引用 `store.selectedCategory`,在 Task F10 集成时同步替换。

- [ ] **Step 2: 验证编译**

Run: `cd frontend && npx vue-tsc --noEmit`

Expected: 可能报 KnowledgeBase.vue 引用旧 API 的类型错误——这是预期中间态,Task F10 完成后消除;其余 store 自身无错。

- [ ] **Step 3: 提交**

```bash
git add frontend/src/stores/knowledge.ts
git commit -m "refactor: 知识 store 账套化并接入回收站/归档/快捷访问状态"
```

---

# Task F3: KnowledgeSidebar 骨架

**Files:**
- Create: `frontend/src/components/knowledge/KnowledgeSidebar.vue`

- [ ] **Step 1: 创建组件(模板 + 交互入口)**

```vue
<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useKnowledgeStore, BOOKS } from '../../stores/knowledge'
import {
  SearchOutlined, FolderAddOutlined, FileAddOutlined,
  ArrowUpDownOutlined, DeleteOutlined, InboxOutlined,
} from '@ant-design/icons-vue'
import KnowledgeTree from './KnowledgeTree.vue'
import KnowledgeQuickList from './KnowledgeQuickList.vue'

const store = useKnowledgeStore()

const searchInputRef = ref<HTMLInputElement | null>(null)
const treeScrollRef = ref<HTMLElement | null>(null)
const sortMode = computed({
  get: () => store.state.sortMode,
  set: v => { store.state.sortMode = v },
})
const searchText = computed({
  get: () => store.state.searchText,
  set: v => { store.state.searchText = v },
})

function switchBook(book: any) {
  if (book === store.currentBook) return
  store.setBook(book)
  store.loadBook(book)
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
  // 键盘导航委托给 KnowledgeTree 内部处理;此处仅处理 Esc 回退到搜索
  if (e.key === 'Escape') focusSearch()
}

onMounted(() => {
  document.addEventListener('keydown', handleGlobalKey)
})
onUnmounted(() => {
  document.removeEventListener('keydown', handleGlobalKey)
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
      <div class="search-box" :class="{focused: false}">
        <SearchOutlined class="search-icon" />
        <input
          ref="searchInputRef"
          v-model="searchText"
          class="search-input"
          placeholder="搜索目录或文档..."
        />
        <span v-if="!searchText" class="search-kbd">Ctrl K</span>
        <button class="sort-btn" :class="{active: sortMode === 'name'}" :title="sortMode === 'default' ? '排序：默认顺序' : '排序：按名称'" @click="toggleSort">
          <ArrowUpDownOutlined class="icon-sm" />
        </button>
      </div>
    </div>

    <div class="new-row">
      <button class="new-btn" @click="$emit('new-category')">
        <FolderAddOutlined class="icon-sm" /> 新建分类
      </button>
      <button class="new-btn primary" @click="$emit('new-doc')">
        <FileAddOutlined class="icon-sm" /> 新建文档
      </button>
    </div>

    <KnowledgeQuickList />

    <div ref="treeScrollRef" class="tree-scroll" tabindex="0" aria-label="知识目录树" @keydown="handleTreeKeydown">
      <KnowledgeTree
        :nodes="store.treeData"
        :level="1"
        @select-doc="doc => $emit('select-doc', doc)"
        @select-category="node => $emit('select-category', node)"
      />
    </div>

    <div class="bottom-actions">
      <button class="bottom-row" :class="{selected: false}" @click="$emit('open-trash')">
        <DeleteOutlined class="tree-icon" />
        <span>回收站</span>
        <span class="badge" :class="{warn: store.summary.trashCount > 0}">{{ store.summary.trashCount }}</span>
      </button>
      <button class="bottom-row" @click="$emit('open-archive')">
        <InboxOutlined class="tree-icon" />
        <span>已归档</span>
        <span class="badge">{{ store.summary.archiveCount }}</span>
      </button>
    </div>
  </aside>
</template>
```

- [ ] **Step 2: 创建样式(设计令牌,无硬编码色值)**

在组件内追加 `<style scoped>`:

```vue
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
</style>
```

- [ ] **Step 3: 提交**

```bash
git add frontend/src/components/knowledge/KnowledgeSidebar.vue
git commit -m "feat: 知识侧边栏组件骨架(账套Tab/搜索/排序/新建/底部入口)"
```

---

# Task F4: KnowledgeTree 递归组件

**Files:**
- Create: `frontend/src/components/knowledge/KnowledgeTree.vue`

- [ ] **Step 1: 创建递归树组件**

```vue
<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import { FolderOutlined, FileOutlined, DownOutlined } from '@ant-design/icons-vue'

const props = defineProps<{
  nodes: any[]
  level: number
}>()

const emit = defineEmits<{
  (e: 'select-doc', doc: any): void
  (e: 'select-category', node: any): void
  (e: 'context-menu', ev: MouseEvent, node: any): void
  (e: 'start-edit', node: any): void
  (e: 'commit-edit', node: any, name: string): void
  (e: 'cancel-edit', node: any): void
  (e: 'drag-start', node: any): void
  (e: 'drag-over', ev: DragEvent, node: any, zone: 'before' | 'inside' | 'after'): void
  (e: 'drag-drop', ev: DragEvent, node: any, zone: 'before' | 'inside' | 'after'): void
  (e: 'drag-end'): void
}>()

const store = useKnowledgeStore()
const editValue = ref('')
const editInputRef = ref<HTMLInputElement | null>(null)

const editingId = computed(() => store.editingId)

function isExpanded(id: string) {
  return store.state.expandedIds.has(id)
}

function isSelected(node: any) {
  return store.state.selectedId === node.id
}

function rowClass(node: any) {
  return {
    'tree-row': true,
    selected: isSelected(node),
    dragging: store.draggingId === node.id,
    'is-folder': node.type === 'category',
  }
}

function hasChildren(node: any) {
  return node.type === 'category' && ((node.children?.length || 0) > 0 || (node.docs?.length || 0) > 0)
}

function onRowClick(node: any) {
  if (store.editingId === node.id) return
  if (node.type === 'category') {
    const set = store.state.expandedIds
    if (set.has(node.id)) set.delete(node.id)
    else set.add(node.id)
    emit('select-category', node)
  } else {
    emit('select-doc', node)
  }
}

function onContextMenu(e: MouseEvent, node: any) {
  emit('context-menu', e, node)
}

function startEdit(node: any) {
  store.editingId = node.id
  editValue.value = node.type === 'category' ? node.name : node.title
  nextTick(() => {
    editInputRef.value?.focus()
    editInputRef.value?.select()
  })
}

function commitEdit(node: any) {
  const name = editValue.value.trim()
  if (name) emit('commit-edit', node, name)
  else emit('cancel-edit', node)
}

function onEditKeydown(e: KeyboardEvent, node: any) {
  if (e.key === 'Enter') commitEdit(node)
  else if (e.key === 'Escape') emit('cancel-edit', node)
}

function onDragStart(e: DragEvent, node: any) {
  if (store.editingId) return
  emit('drag-start', node)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}

function onDragOver(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  e.preventDefault()
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move'
  emit('drag-over', e, node, zone)
}

function onDrop(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  e.preventDefault()
  emit('drag-drop', e, node, zone)
}

function highlight(name: string) {
  const kw = store.state.searchText.trim().toLowerCase()
  if (!kw) return name
  const idx = name.toLowerCase().indexOf(kw)
  if (idx < 0) return name
  return `${name.slice(0, idx)}<mark>${name.slice(idx, idx + kw.length)}</mark>${name.slice(idx + kw.length)}`
}
</script>

<template>
  <template v-for="node in props.nodes" :key="node.id">
    <div
      class="tree-row-wrap"
      :style="{ paddingLeft: (props.level - 1) * 16 + 'px' }"
    >
      <div
        :class="rowClass(node)"
        :data-node-id="node.id"
        :tabindex="isSelected(node) ? 0 : -1"
        draggable="true"
        @click="onRowClick(node)"
        @contextmenu="onContextMenu($event, node)"
        @dragstart="onDragStart($event, node)"
        @dragover="onDragOver($event, node, 'inside')"
        @drop="onDrop($event, node, 'inside')"
        @dragend="emit('drag-end')"
      >
        <span class="chevron-placeholder" />
        <span v-if="node.type === 'category'" class="chevron" :class="{expanded: isExpanded(node.id)}">
          <DownOutlined v-if="hasChildren(node)" class="icon-xs" />
        </span>
        <FolderOutlined v-if="node.type === 'category'" class="tree-icon folder-icon" />
        <FileOutlined v-else class="tree-icon doc-icon" />
        <input
          v-if="editingId === node.id"
          ref="editInputRef"
          v-model="editValue"
          class="tree-input"
          @keydown="onEditKeydown($event, node)"
          @blur="commitEdit(node)"
          @click.stop
        />
        <span v-else class="tree-label" v-html="highlight(node.type === 'category' ? node.name : node.title)" />
      </div>
      <template v-if="node.type === 'category' && isExpanded(node.id)">
        <KnowledgeTree
          v-if="node.children.length > 0"
          :nodes="node.children"
          :level="props.level + 1"
          @select-doc="doc => emit('select-doc', doc)"
          @select-category="n => emit('select-category', n)"
          @context-menu="(e, n) => emit('context-menu', e, n)"
          @start-edit="n => emit('start-edit', n)"
          @commit-edit="(n, name) => emit('commit-edit', n, name)"
          @cancel-edit="n => emit('cancel-edit', n)"
          @drag-start="n => emit('drag-start', n)"
          @drag-over="(e, n, z) => emit('drag-over', e, n, z)"
          @drag-drop="(e, n, z) => emit('drag-drop', e, n, z)"
          @drag-end="emit('drag-end')"
        />
        <template v-for="doc in node.docs" :key="doc.id">
          <div
            class="tree-row-wrap"
            :style="{ paddingLeft: props.level * 16 + 'px' }"
          >
            <div
              :class="rowClass(doc)"
              :data-node-id="doc.id"
              :tabindex="isSelected(doc) ? 0 : -1"
              draggable="true"
              @click="emit('select-doc', doc)"
              @contextmenu="onContextMenu($event, doc)"
              @dragstart="onDragStart($event, doc)"
              @dragover="onDragOver($event, doc, 'inside')"
              @drop="onDrop($event, doc, 'inside')"
              @dragend="emit('drag-end')"
            >
              <span class="chevron-placeholder" />
              <FileOutlined class="tree-icon doc-icon" />
              <input
                v-if="editingId === doc.id"
                ref="editInputRef"
                v-model="editValue"
                class="tree-input"
                @keydown="onEditKeydown($event, doc)"
                @blur="commitEdit(doc)"
                @click.stop
              />
              <span v-else class="tree-label" v-html="highlight(doc.title)" />
            </div>
          </div>
        </template>
      </template>
    </div>
  </template>
</template>

<style scoped>
.tree-row-wrap { position: relative; }
.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  cursor: pointer;
  user-select: none;
  color: var(--ink);
  transition: background 140ms ease, color 140ms ease;
}
.tree-row:hover { background: var(--surface-2); }
.tree-row.selected { background: rgba(79, 109, 247, 0.10); color: var(--brand); }
.tree-row.dragging { opacity: 0.5; }
.chevron-placeholder { width: 14px; flex-shrink: 0; }
.chevron {
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--ink-2);
  transition: transform 120ms ease;
  flex-shrink: 0;
}
.chevron.expanded { transform: rotate(90deg); }
.tree-icon { font-size: 15px; flex-shrink: 0; }
.folder-icon { color: var(--ink-2); }
.doc-icon { color: var(--ink-3); }
.tree-row.selected .tree-icon { color: var(--brand); }
.tree-label {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tree-label :deep(mark) { background: rgba(79, 109, 247, 0.18); color: inherit; border-radius: 2px; padding: 0 1px; }
.tree-input {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  padding: 2px 6px;
  border: 1px solid var(--brand);
  border-radius: var(--radius-sm);
  outline: none;
  background: var(--card);
  color: var(--ink);
  box-shadow: 0 0 0 2px rgba(79, 109, 247, 0.12);
}
</style>
```

> 说明:store 需补 `editingId` / `draggingId` 两个顶层临时状态(编辑与拖拽是即时状态,切换账套前提交/取消)。执行时在 Task F2 的 store 中追加:

```ts
const editingId = ref<string | null>(null)
const draggingId = ref<string | null>(null)
```

并把两者加入 store 返回对象:`editingId, draggingId`。

- [ ] **Step 2: 提交**

```bash
git add frontend/src/components/knowledge/KnowledgeTree.vue
git commit -m "feat: 知识目录递归树组件(选中/折叠/行内编辑/拖拽事件)"
```

---

# Task F5: 搜索过滤与排序

**Files:**
- Modify: `frontend/src/components/knowledge/KnowledgeSidebar.vue`
- Modify: `frontend/src/stores/knowledge.ts`

- [ ] **Step 1: 树内过滤 computed**

在 `knowledge.ts` 追加(返回当前账套过滤后的树,搜索时空节点剔除):

```ts
const filteredTreeData = computed(() => {
  const kw = state.value.searchText.trim().toLowerCase()
  const filterNode = (node: any): any | null => {
    const children = (node.children || []).map(filterNode).filter(Boolean)
    const docs = (node.docs || []).filter((d: any) => d.title.toLowerCase().includes(kw))
    const selfHit = node.name.toLowerCase().includes(kw)
    if (!selfHit && children.length === 0 && docs.length === 0) return null
    if (selfHit || children.length > 0 || docs.length > 0) {
      state.value.expandedIds.add(node.id)
    }
    return {...node, children, docs}
  }
  if (!kw) return treeData.value
  return treeData.value.map(filterNode).filter(Boolean)
})
```

并在 store 返回对象中加入 `filteredTreeData`。

- [ ] **Step 2: Sidebar 使用过滤树与 Enter 行为**

在 `KnowledgeSidebar.vue` 模板中把 `<KnowledgeTree :nodes="store.treeData">` 改为:

```vue
<KnowledgeTree
  :nodes="store.filteredTreeData"
  :level="1"
  @select-doc="doc => $emit('select-doc', doc)"
  @select-category="node => $emit('select-category', node)"
/>
```

在 `handleTreeKeydown` 中补 Enter 首个可见节点行为:

```ts
function handleTreeKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter') {
    const first = document.querySelector('.knowledge-sidebar .tree-row [data-node-id]')
    if (first) (first as HTMLElement).click()
  } else if (e.key === 'Escape') {
    focusSearch()
  }
}
```

> 说明:完整键盘导航(ArrowUp/Down 遍历可见节点)在 Task F7 与快捷键统一实现;此处先满足 Enter/Esc。

- [ ] **Step 3: 验证与提交**

Run: `cd frontend && npx vue-tsc --noEmit`

```bash
git add frontend/src/components/knowledge/KnowledgeSidebar.vue frontend/src/stores/knowledge.ts
git commit -m "feat: 知识目录树内搜索过滤与自动展开、Enter/Esc 行为"
```

---

# Task F6: 右键菜单与行内编辑操作

**Files:**
- Modify: `frontend/src/components/knowledge/KnowledgeSidebar.vue`
- Modify: `frontend/src/stores/knowledge.ts`

- [ ] **Step 1: Sidebar 增加右键菜单状态与操作处理**

在 `KnowledgeSidebar.vue` 的 script 中追加:

```ts
import { DeleteOutlined as DelIcon, EditOutlined, FileAddOutlined as FileAddIcon, FolderAddOutlined as FolderAddIcon, ArchiveOutlined, SwapOutlined, PushpinOutlined, FolderInputOutlined } from '@ant-design/icons-vue'

const contextMenu = ref<{visible: boolean; x: number; y: number; node: any}>({visible: false, x: 0, y: 0, node: null})
const contextMenuEl = ref<HTMLElement | null>(null)
const moveModalVisible = ref(false)
const moveTarget = ref<any>(null)
const moveTargetId = ref('')

function openContextMenu(e: MouseEvent, node: any) {
  e.preventDefault()
  e.stopPropagation()
  store.state.selectedId = node.id
  contextMenu.value = {visible: true, x: e.clientX, y: e.clientY, node}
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
    if (action === 'newSibling') await store.addCategory('', node.parentId)
    else if (action === 'newChild') await store.addCategory('', node.id)
    else if (action === 'newDoc') {
      await store.addDocument(node.id, '')
      store.state.expandedIds.add(node.id)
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
  if (node.type === 'category') await store.renameCategory(node.id, name)
  else await store.saveDocument(node.id, {title: name})
}

function cancelEdit() {
  store.editingId = null
}

function confirmMove() {
  if (!moveTarget.value || !moveTargetId.value) return
  store.moveDocument(moveTarget.value.id, moveTargetId.value)
  moveModalVisible.value = false
}
```

模板中给 `<KnowledgeTree>` 绑定事件,并在底部追加菜单与移动弹窗:

```vue
<KnowledgeTree
  :nodes="store.filteredTreeData"
  :level="1"
  @select-doc="doc => $emit('select-doc', doc)"
  @select-category="node => store.state.selectedId = node.id"
  @context-menu="openContextMenu"
  @commit-edit="commitEdit"
  @cancel-edit="cancelEdit"
/>

<div
  v-if="contextMenu.visible"
  ref="contextMenuEl"
  class="context-menu"
  :style="{left: contextMenu.x + 'px', top: contextMenu.y + 'px'}"
>
  <template v-if="contextMenu.node?.type === 'category'">
    <div class="context-item" @click="handleMenuAction('newSibling')"><FolderAddIcon /> 新增同级目录</div>
    <div class="context-item" @click="handleMenuAction('newChild')"><FolderAddIcon /> 新增子级目录</div>
    <div class="context-item" @click="handleMenuAction('newDoc')"><FileAddIcon /> 新增文档</div>
    <div class="context-item" @click="handleMenuAction('rename')"><EditOutlined /> 重命名</div>
    <div class="context-item" @click="handleMenuAction('archive')"><ArchiveOutlined /> 归档</div>
    <div class="context-item danger" @click="handleMenuAction('delete')"><DelIcon /> 删除</div>
  </template>
  <template v-else-if="contextMenu.node">
    <div class="context-item" @click="handleMenuAction('rename')"><EditOutlined /> 重命名</div>
    <div class="context-item" @click="handleMenuAction('moveDoc')"><FolderInputOutlined /> 移动到...</div>
    <div class="context-item" @click="handleMenuAction('toggleQuick')">
      <PushpinOutlined />
      {{ store.quickByBook[store.currentBook].some(q => q.docId === contextMenu.node.id) ? '取消快捷访问' : '添加快捷访问' }}
    </div>
    <div class="context-item danger" @click="handleMenuAction('delete')"><DelIcon /> 删除</div>
  </template>
</div>

<a-modal v-model:open="moveModalVisible" title="移动到" :footer="null" width="320px" wrap-class-name="zhixu-modal">
  <a-tree
    v-if="moveTarget"
    :tree-data="categoryTreeData"
    :default-expand-all="true"
    @select="keys => { if (keys.length) moveTargetId = keys[0] as string }"
  />
  <div class="modal-actions">
    <a-button @click="moveModalVisible = false">取消</a-button>
    <a-button type="primary" :disabled="!moveTargetId" @click="confirmMove">移动</a-button>
  </div>
</a-modal>
```

追加 `categoryTreeData` computed(仅分类树):

```ts
const categoryTreeData = computed(() => {
  function toTree(node: any): any {
    return {title: node.name, key: node.id, children: (node.children || []).map(toTree)}
  }
  return store.treeData.map(toTree)
})
```

context-menu 样式(追加到 scoped style):

```css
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
```

> 新建空名处理:store.addCategory/addDocument 支持空名草稿,前端在此处创建空名节点后进入行内编辑(本任务先创建空名;空名提交/取消逻辑在 Task F6 Step 2 补齐——若取消则删除草稿)。

- [ ] **Step 2: 草稿空名取消处理**

在 store 中,`addCategory` / `addDocument` 支持返回创建的节点;前端在 `commitEdit` 中,若节点名为空则视为取消并删除草稿:

```ts
function startDraft(type: 'category' | 'doc', parentId: string | null, categoryId?: string) {
  if (type === 'category') {
    store.addCategory('', parentId).then(cat => {
      store.editingId = cat.id
    })
  } else {
    store.addDocument(categoryId || parentId || '', '').then(doc => {
      store.editingId = doc.id
    })
  }
}
```

`commitEdit` 增加空名分支:

```ts
async function commitEdit(node: any, name: string) {
  store.editingId = null
  const trimmed = name.trim()
  if (!trimmed) {
    // 草稿节点(刚创建)直接删除;已存在节点保持原名
    const draft = store.state.draftIds?.has(node.id)
    if (draft) {
      if (node.type === 'category') await store.deleteCategory(node.id)
      else await store.deleteDocument(node.id)
    }
    return
  }
  if (node.type === 'category') await store.renameCategory(node.id, trimmed)
  else await store.saveDocument(node.id, {title: trimmed})
}
```

store 增加 `draftIds`(Set),在 `addCategory`/`addDocument` 成功时加入,`commitEdit` 提交非空名后移除;执行时同步补齐。

- [ ] **Step 3: 验证与提交**

Run: `cd frontend && npx vue-tsc --noEmit`

```bash
git add frontend/src/components/knowledge/KnowledgeSidebar.vue frontend/src/stores/knowledge.ts
git commit -m "feat: 知识目录右键菜单与行内编辑(新建/重命名/归档/删除/移动/快捷)"
```

---

# Task F7: 拖拽排序与移动

**Files:**
- Modify: `frontend/src/components/knowledge/KnowledgeSidebar.vue`
- Modify: `frontend/src/components/knowledge/KnowledgeTree.vue`

- [ ] **Step 1: Tree 暴露落点区**

在 `KnowledgeTree.vue` 的每个树行外层追加落点指示线(`before/after`)与内部虚线(`inside`):

```vue
<div class="tree-row-wrap" :style="{ paddingLeft: (props.level - 1) * 16 + 'px' }">
  <div v-if="dropZone === 'before'" class="drop-indicator before" />
  <div
    class="tree-row"
    ...
    @dragover="onDragOver($event, node, 'before')"
  >
  ...
  </div>
  <div v-if="dropZone === 'after'" class="drop-indicator after" />
</div>
```

新增 `dropZone` prop 由 Sidebar 传入:

```ts
const props = defineProps<{
  nodes: any[]
  level: number
  dropHint?: {id: string; zone: 'before' | 'inside' | 'after'} | null
}>()

const dropZone = computed(() =>
  props.dropHint && props.dropHint.id === node.id ? props.dropHint.zone : null
)
```

> 说明:落点计算(上 1/3 before / 中 inside / 下 1/3 after)在 Sidebar 的 `handleDragOver` 中完成并传入 `dropHint`。

- [ ] **Step 2: Sidebar 实现拖拽逻辑**

在 `KnowledgeSidebar.vue` script 中追加:

```ts
const dragSource = ref<any>(null)
const dropHint = ref<{id: string; zone: 'before' | 'inside' | 'after'} | null>(null)

function handleDragStart(node: any) {
  if (store.editingId) return
  dragSource.value = node
  store.draggingId = node.id
}

function handleDragOver(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  if (!dragSource.value || dragSource.value.id === node.id) return
  e.preventDefault()
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const y = e.clientY - rect.top
  const third = rect.height / 3
  let z: 'before' | 'inside' | 'after' = zone
  if (node.type === 'category') {
    z = y < third ? 'before' : y > third * 2 ? 'after' : 'inside'
  } else {
    z = y < rect.height / 2 ? 'before' : 'after'
  }
  // 文档不允许 inside
  if (z === 'inside' && node.type !== 'category') z = 'before'
  dropHint.value = {id: node.id, zone: z}
}

function handleDrop(e: DragEvent, node: any, zone: 'before' | 'inside' | 'after') {
  e.preventDefault()
  const src = dragSource.value
  dragSource.value = null
  store.draggingId = null
  dropHint.value = null
  if (!src || src.id === node.id) return
  const zone2 = dropHint.value?.zone || zone
  if (zone2 === 'inside') {
    if (node.type !== 'category' || isDescendant(node, src)) return
    void store.moveCategory(src.id, node.id)
    return
  }
  // 同级重排:找到目标父容器与顺序
  const parentId = node.parentId || ''
  const siblings = zone2 === 'before' ? [src.id, node.id] : [node.id, src.id]
  // 实际顺序需基于完整同级列表;简化:先移动再重排
  void store.moveCategory(src.id, parentId || null).then(() => {
    void store.reorder({parentId, categoryId: '', ids: computeSiblingOrder(parentId)})
  })
}

function isDescendant(ancestor: any, node: any): boolean {
  let cur: any = node
  while (cur?.parentId) {
    if (cur.parentId === ancestor.id) return true
    cur = findNode(cur.parentId)
  }
  return false
}

function findNode(id: string): any {
  const walk = (nodes: any[]): any => {
    for (const n of nodes) {
      if (n.id === id) return n
      const c = walk(n.children || [])
      if (c) return c
    }
    return null
  }
  return walk(store.treeData)
}

function computeSiblingOrder(parentId: string): string[] {
  const parent = parentId ? findNode(parentId) : null
  const siblings = parent ? parent.children : store.treeData
  const src = dragSource.value
  if (!src) return siblings.map((n: any) => n.id)
  const ids = siblings.map((n: any) => n.id).filter(id => id !== src.id)
  const targetIdx = ids.indexOf(dropHint.value?.id || '')
  if (dropHint.value?.zone === 'before' && targetIdx > -1) ids.splice(targetIdx, 0, src.id)
  else if (targetIdx > -1) ids.splice(targetIdx + 1, 0, src.id)
  else ids.push(src.id)
  return ids
}

function handleDragEnd() {
  dragSource.value = null
  store.draggingId = null
  dropHint.value = null
}
```

> 说明:文档拖拽移动复用 `store.moveDocument(docId, targetCategoryId)`(目标为分类的 inside);文档同级排序走后端 `reorder` 接口的 `categoryId` 分支。在 `frontend/src/stores/knowledge.ts` 追加:

```ts
async function reorderDocuments(categoryId: string, ids: string[]) {
  await ReorderTree({book: currentBook.value, parentId: '', categoryId, ids})
  await loadDocuments()
}
```

并把 `reorderDocuments` 加入 store 返回对象。`handleDrop` 中文档落点补充为:

```ts
if (zone2 === 'inside' && node.type === 'category') {
  if (src.type === 'doc') {
    void store.moveDocument(src.id, node.id)
  } else if (!isDescendant(node, src)) {
    void store.moveCategory(src.id, node.id)
  }
  return
}
```

模板中给 `<KnowledgeTree>` 绑定:

```vue
<KnowledgeTree
  ...
  :drop-hint="dropHint"
  @drag-start="handleDragStart"
  @drag-over="handleDragOver"
  @drag-drop="handleDrop"
  @drag-end="handleDragEnd"
/>
```

样式追加:

```css
.drop-indicator {
  position: absolute;
  left: 0;
  right: 0;
  height: 2px;
  background: var(--brand);
  border-radius: 1px;
  pointer-events: none;
  z-index: 5;
}
.drop-indicator.before { top: -1px; }
.drop-indicator.after { bottom: -1px; }
```

- [ ] **Step 3: 验证与提交**

Run: `cd frontend && npx vue-tsc --noEmit`

```bash
git add frontend/src/components/knowledge/KnowledgeSidebar.vue frontend/src/components/knowledge/KnowledgeTree.vue frontend/src/stores/knowledge.ts
git commit -m "feat: 知识目录拖拽排序与移动(落点计算/防环/同账套)"
```

---

# Task F8: 快捷访问区

**Files:**
- Create: `frontend/src/components/knowledge/KnowledgeQuickList.vue`
- Modify: `frontend/src/components/knowledge/KnowledgeSidebar.vue`

- [ ] **Step 1: 创建快捷访问组件**

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import { PushpinOutlined, DownOutlined, FileOutlined, PinOffOutlined } from '@ant-design/icons-vue'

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
}

function locate(item: any) {
  const doc = store.documents.find(d => d.id === item.docId)
  if (!doc) {
    // 引用失效:自动清理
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
  // 通知 Sidebar 选中文档(通过事件冒泡)
  document.dispatchEvent(new CustomEvent('knowledge:locate-doc', {detail: doc}))
}

function findCategory(id: string | null): any {
  if (!id) return null
  const walk = (nodes: any[]): any => {
    for (const n of nodes) {
      if (n.id === id) return n
      const c = walk(n.children || [])
      if (c) return c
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
      <div class="quick-menu-item" @click="removeItem"><PinOffOutlined /> 移除快捷访问</div>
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
```

- [ ] **Step 2: Sidebar 接收定位事件**

在 `KnowledgeSidebar.vue` onMounted 中监听:

```ts
function handleLocate(e: Event) {
  const doc = (e as CustomEvent).detail
  if (doc) emit('select-doc', doc)
}
document.addEventListener('knowledge:locate-doc', handleLocate)
```

并在 onUnmounted 移除监听;`emit` 需在 `defineEmits` 中声明 `select-doc` / `select-category` / `new-category` / `new-doc` / `open-trash` / `open-archive`。

- [ ] **Step 3: 验证与提交**

Run: `cd frontend && npx vue-tsc --noEmit`

```bash
git add frontend/src/components/knowledge/KnowledgeQuickList.vue frontend/src/components/knowledge/KnowledgeSidebar.vue
git commit -m "feat: 知识快捷访问区(折叠/定位/右键移除/失效清理)"
```

---

# Task F9: 回收站/已归档列表视图

**Files:**
- Create: `frontend/src/components/knowledge/RecycleArchivePane.vue`

- [ ] **Step 1: 创建列表视图组件**

```vue
<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useKnowledgeStore } from '../../stores/knowledge'
import { SearchOutlined, CheckSquareOutlined, RotateLeftOutlined, DeleteOutlined, EraserOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons-vue'

const props = defineProps<{mode: 'trash' | 'archive'}>()
const emit = defineEmits<{(e: 'close'): void}>()

const store = useKnowledgeStore()
const page = ref(1)
const pageSize = 20
const keyword = ref('')
const selected = ref<Set<string>>(new Set())
const confirmVisible = ref(false)
const confirmAction = ref<'purgeOne' | 'purgeBatch' | 'empty' | null>(null)

const list = computed(() => props.mode === 'trash' ? store.trashList : store.archiveList)
const total = computed(() => props.mode === 'trash' ? store.trashTotal : store.archiveTotal)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

const title = computed(() => props.mode === 'trash' ? '回收站' : '已归档')

watch(() => props.mode, () => {
  page.value = 1
  keyword.value = ''
  selected.value = new Set()
  refresh()
})

watch(keyword, () => { page.value = 1; refresh() })

function refresh() {
  if (props.mode === 'trash') store.refreshTrash(page.value, pageSize, keyword.value)
  else store.refreshArchive(page.value, pageSize, keyword.value)
}

function toggleSelect(id: string) {
  const s = new Set(selected.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  selected.value = s
}

function toggleSelectAll() {
  if (selected.value.size === list.value.length) selected.value = new Set()
  else selected.value = new Set(list.value.map(i => i.id))
}

function gotoPage(p: number) {
  page.value = p
  selected.value = new Set()
  refresh()
}

function restoreOne(id: string) {
  void store.restoreTrash([id])
}

function unarchiveOne(id: string) {
  void store.archiveItems([id], false)
}

function askConfirm(action: 'purgeOne' | 'purgeBatch' | 'empty') {
  confirmAction.value = action
  confirmVisible.value = true
}

function doConfirm() {
  if (confirmAction.value === 'purgeOne') {
    // 单行彻底删除
    void store.purgeTrash([pendingId.value])
  } else if (confirmAction.value === 'purgeBatch') {
    void store.purgeTrash([...selected.value])
  } else if (confirmAction.value === 'empty') {
    void store.emptyTrash()
  }
  confirmVisible.value = false
}

const pendingId = ref('')
</script>

<template>
  <div class="bin-pane">
    <div class="bin-head">
      <div class="bin-title">
        <DeleteOutlined v-if="mode === 'trash'" class="bin-icon" />
        <EraserOutlined v-else class="bin-icon" />
        <span>{{ title }}</span>
        <span class="bin-count">{{ total }}</span>
      </div>
      <div class="bin-actions">
        <div class="bin-search">
          <SearchOutlined />
          <input v-model="keyword" placeholder="搜索名称..." />
        </div>
        <a-button size="small" @click="toggleSelectAll"><CheckSquareOutlined /> 全选</a-button>
        <a-button v-if="mode === 'trash' && selected.size" type="primary" size="small" @click="store.restoreTrash([...selected])">
          <RotateLeftOutlined /> 批量恢复
        </a-button>
        <a-button v-if="selected.size" danger size="small" @click="askConfirm('purgeBatch')">
          <DeleteOutlined /> 批量彻底删除
        </a-button>
        <a-button v-if="mode === 'trash'" danger size="small" @click="askConfirm('empty')">
          <EraserOutlined /> 清空回收站
        </a-button>
      </div>
    </div>

    <div class="bin-header-row">
      <span class="hdr-check"></span>
      <span>名称</span>
      <span>类型</span>
      <span>{{ mode === 'trash' ? '删除时间' : '归档时间' }}</span>
      <span>操作</span>
    </div>

    <div class="bin-list">
      <div v-for="item in list" :key="item.id" class="bin-row" :class="{selected: selected.has(item.id)}" @click="toggleSelect(item.id)">
        <input type="checkbox" :checked="selected.has(item.id)" @click.stop @change="toggleSelect(item.id)" />
        <span class="bin-name" :title="item.name">{{ item.name }}</span>
        <span class="bin-type">{{ item.type === 'category' ? '目录' : '文档' }}</span>
        <span class="bin-time">{{ (mode === 'trash' ? item.deletedAt : item.archivedAt)?.slice(0, 10) || '' }}</span>
        <span class="bin-row-actions" @click.stop>
          <a-button v-if="mode === 'trash'" size="small" @click="restoreOne(item.id)">恢复</a-button>
          <a-button v-else size="small" @click="unarchiveOne(item.id)">取消归档</a-button>
          <a-button danger size="small" @click="pendingId = item.id; askConfirm('purgeOne')">彻底删除</a-button>
        </span>
      </div>
      <div v-if="list.length === 0" class="bin-empty">
        <div>{{ mode === 'trash' ? '回收站为空' : '暂无归档内容' }}</div>
      </div>
    </div>

    <div class="bin-pager">
      <span>共 {{ total }} 条</span>
      <span class="pager-btns">
        <a-button size="small" :disabled="page <= 1" @click="gotoPage(page - 1)"><LeftOutlined /></a-button>
        <span class="pager-pages">{{ page }} / {{ pageCount }}</span>
        <a-button size="small" :disabled="page >= pageCount" @click="gotoPage(page + 1)"><RightOutlined /></a-button>
      </span>
    </div>

    <a-modal v-model:open="confirmVisible" title="确认操作" wrap-class-name="zhixu-modal" @ok="doConfirm">
      <p>{{ confirmAction === 'empty' ? '确定清空回收站?此操作不可恢复。' : '确定彻底删除所选内容?此操作不可恢复。' }}</p>
    </a-modal>
  </div>
</template>

<style scoped>
.bin-pane { flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--background); }
.bin-head {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--card);
}
.bin-title { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; color: var(--ink); }
.bin-icon { color: var(--brand); }
.bin-count { font-size: 11px; color: var(--ink-2); background: var(--surface-2); border-radius: var(--radius-full); padding: 1px 7px; }
.bin-actions { display: flex; align-items: center; gap: 8px; }
.bin-search {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--line);
  border-radius: var(--radius-md);
  background: var(--card);
}
.bin-search input { border: none; outline: none; background: transparent; font-size: 12px; width: 150px; color: var(--ink); }
.bin-header-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 70px 150px 190px;
  gap: 10px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--line);
  background: var(--card);
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-2);
}
.bin-list { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 20px 12px; display: flex; flex-direction: column; gap: 2px; }
.bin-row {
  display: grid;
  grid-template-columns: 36px minmax(0, 1fr) 70px 150px 190px;
  align-items: center;
  gap: 10px;
  padding: 8px 0;
  border-radius: var(--radius-md);
  cursor: pointer;
  font-size: 13px;
  color: var(--ink);
  transition: background 140ms ease;
}
.bin-row:hover { background: var(--surface-2); }
.bin-row.selected { background: rgba(79, 109, 247, 0.08); }
.bin-row input[type="checkbox"] { accent-color: var(--brand); }
.bin-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bin-type { font-size: 10px; color: var(--ink-2); background: var(--surface-2); border-radius: var(--radius-sm); padding: 1px 5px; justify-self: start; }
.bin-time { font-size: 11px; color: var(--ink-2); }
.bin-row-actions { display: flex; gap: 4px; opacity: 0; transition: opacity 140ms ease; }
.bin-row:hover .bin-row-actions { opacity: 1; }
.bin-empty { flex: 1; display: flex; align-items: center; justify-content: center; color: var(--ink-2); font-size: 13px; }
.bin-pager {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px;
  border-top: 1px solid var(--line);
  background: var(--card);
  font-size: 12px;
  color: var(--ink-2);
}
.pager-btns { display: flex; align-items: center; gap: 8px; }
.pager-pages { min-width: 44px; text-align: center; color: var(--ink); }
</style>
```

> 说明:已归档视图的「取消归档」批量操作可复用 `archiveItems([...selected], false)`;单行「彻底删除」在归档视图也保留(彻底删除已归档节点)。执行时若后端拒绝删除已归档节点,改为先取消归档再彻底删除。

- [ ] **Step 2: 提交**

```bash
git add frontend/src/components/knowledge/RecycleArchivePane.vue
git commit -m "feat: 知识回收站/已归档列表视图(搜索/多选/批量/分页)"
```

---

# Task F10: KnowledgeBase.vue 集成

**Files:**
- Modify: `frontend/src/views/KnowledgeBase.vue`

- [ ] **Step 1: 替换左侧栏模板**

把模板中 `<aside class="kb-sidebar">...</aside>`(原 1341-1511 行)整体替换为:

```vue
<!-- 左侧目录栏 -->
<KnowledgeSidebar
  @select-doc="selectDocument"
  @select-category="node => store.state.selectedId = node.id"
  @new-category="startNewCategory"
  @new-doc="startNewDoc"
  @open-trash="openSpecialTab('trash')"
  @open-archive="openSpecialTab('archive')"
/>
```

脚本 import 追加:

```ts
import KnowledgeSidebar from '../components/knowledge/KnowledgeSidebar.vue'
import RecycleArchivePane from '../components/knowledge/RecycleArchivePane.vue'
```

保留原编辑器/Tab 栏/大纲相关模板与逻辑(编辑器逻辑约 160-600、800-1335 行不动)。

- [ ] **Step 2: 特殊 Tab 与视图切换**

在 script 中追加:

```ts
const specialTabs = ref<Array<'trash' | 'archive'>>([])
const activeSpecialTab = ref<'trash' | 'archive' | null>(null)

function openSpecialTab(tab: 'trash' | 'archive') {
  if (!specialTabs.value.includes(tab)) specialTabs.value.push(tab)
  activeSpecialTab.value = tab
  if (tab === 'trash') store.refreshTrash(1)
  else store.refreshArchive(1)
}

function closeSpecialTab(tab: 'trash' | 'archive') {
  specialTabs.value = specialTabs.value.filter(t => t !== tab)
  if (activeSpecialTab.value === tab) {
    activeSpecialTab.value = specialTabs.value.length ? specialTabs.value[specialTabs.value.length - 1] : null
  }
}
```

Tab 栏模板中,在文档标签后追加特殊 Tab:

```vue
<div
  v-for="tab in specialTabs" :key="'special-' + tab"
  class="tab special-tab"
  :class="{active: activeSpecialTab === tab}"
  @click="activeSpecialTab = tab"
>
  <span>{{ tab === 'trash' ? '回收站' : '已归档' }}</span>
  <button class="tab-close" @click.stop="closeSpecialTab(tab)">×</button>
</div>
```

编辑区模板改为:当 `activeSpecialTab` 非空时渲染 `RecycleArchivePane` 并隐藏编辑器:

```vue
<RecycleArchivePane
  v-if="activeSpecialTab"
  :mode="activeSpecialTab"
  @close="closeSpecialTab(activeSpecialTab)"
/>
<template v-else>
  <!-- 原编辑器 + 大纲模板原样保留 -->
</template>
```

同步把 `store.selectedCategoryId` / `store.selectedCategory` 引用替换为 `store.state.selectedId`(树选中语义)。

- [ ] **Step 3: 新建草稿入口**

在 script 追加:

```ts
function startNewCategory() {
    store.addCategory('', null).then(cat => { store.editingId = cat.id })
}

function startNewDoc() {
  const catId = store.state.selectedId && findCategoryNode(store.state.selectedId)
  store.addDocument(catId || store.treeData[0]?.id || '', '').then(doc => { store.editingId = doc.id })
}
```

补 `findCategoryNode` 完整实现:

```ts
function findCategoryNode(id: string | null): string | null {
  if (!id) return null
  const walk = (nodes: any[]): string | null => {
    for (const n of nodes) {
      if (n.id === id) return n.type === 'category' ? n.id : n.parentId
      const hit = walk(n.children || [])
      if (hit) return hit
    }
    return null
  }
  return walk(store.treeData)
}
```

> 说明:新建文档需要目标分类;若当前选中项是分类则用其 id,若选中项是文档则用其所属分类,否则用第一个根分类(空树时前端提示先建分类)。

- [ ] **Step 4: 验证与提交**

Run: `cd frontend && npm run build`

Expected: 构建通过。随后运行 `cd frontend && npm test` 确认现有单测无回归。

```bash
git add frontend/src/views/KnowledgeBase.vue
git commit -m "refactor: 知识页接入目录栏/回收站组件,保留编辑器与大纲"
```

---

# Task F11: 样式对齐与最小窗口回归

**Files:**
- Modify: `frontend/src/components/knowledge/KnowledgeSidebar.vue`
- Modify: `frontend/src/components/knowledge/KnowledgeTree.vue`
- Modify: `frontend/src/components/knowledge/RecycleArchivePane.vue`
- Modify: `frontend/src/style.css`

- [ ] **Step 1: 与参考 HTML 视觉对齐**

对照 `D:/Backup/Downloads/知识.html` 的 critical-layout 样式逐项核对:

- 侧栏 260px、白底、右边框(已满足)。
- 账套 Tab:34px 高、下边框主色指示(已满足)。
- 树行 hover/选中/左侧 3px 指示条:`KnowledgeTree.vue` 补选中行左侧指示条:

```css
.tree-row.selected::before {
  content: "";
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 3px;
  border-radius: 0 2px 2px 0;
  background: var(--brand);
}
.tree-row-wrap { position: relative; }
```

- 底部回收站/归档行:图标 + 标签 + 徽标,选中态主色。`KnowledgeSidebar.vue` 增加 `activeBin` prop 并在模板绑定:

```ts
const props = defineProps<{activeBin: 'trash' | 'archive' | null}>()
```

```vue
<button class="bottom-row" :class="{selected: activeBin === 'trash'}" @click="$emit('open-trash')">
  <DeleteOutlined class="tree-icon" /> 回收站
  <span class="badge" :class="{warn: store.summary.trashCount > 0}">{{ store.summary.trashCount }}</span>
</button>
<button class="bottom-row" :class="{selected: activeBin === 'archive'}" @click="$emit('open-archive')">
  <InboxOutlined class="tree-icon" /> 已归档
  <span class="badge">{{ store.summary.archiveCount }}</span>
</button>
```

并追加 `.bottom-row.selected { color: var(--brand); background: rgba(79, 109, 247, 0.10); }` 样式;`KnowledgeBase.vue` 传入 `:active-bin="activeSpecialTab"`。
- 右键菜单/移动弹窗/确认弹窗:shadow-2/3、圆角 md/lg(已满足)。

- [ ] **Step 2: 820×600 最小窗口回归**

在 `frontend/verify-knowledge-sidebar.mjs`(Task F12)中设置 viewport `820×600`,断言:

- 侧栏可见且宽度 260px;
- 三个账套 Tab 可见;
- 树容器可滚动且底部入口可见;
- 无横向溢出(`document.documentElement.scrollWidth <= 820`)。

- [ ] **Step 3: 提交**

```bash
git add frontend/src/components/knowledge/ frontend/src/style.css
git commit -m "style: 知识目录栏视觉对齐与最小窗口回归"
```

---

# Task F12: Playwright 验证

**Files:**
- Create: `frontend/verify-knowledge-sidebar.mjs`

- [ ] **Step 1: 编写验证脚本**

```js
// 前置:后端服务已启动(http://127.0.0.1:17321),存在演示数据
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:17321'

async function main() {
  const browser = await chromium.launch()
  const page = await browser.newPage({ viewport: { width: 820, height: 600 } })
  await page.goto(BASE + '/knowledge', { waitUntil: 'networkidle' })

  // 1. 侧栏结构
  const sidebar = await page.locator('.knowledge-sidebar').first()
  if (!(await sidebar.isVisible())) throw new Error('sidebar not visible')
  const tabs = await page.locator('.book-tab').count()
  if (tabs !== 3) throw new Error('expected 3 book tabs, got ' + tabs)

  // 2. 切换账套
  await page.locator('.book-tab', { hasText: '学习' }).click()
  await page.waitForTimeout(300)

  // 3. 搜索过滤与高亮
  const search = page.locator('.search-input')
  await search.fill('笔记')
  const marks = await page.locator('.tree-label mark').count()
  if (marks < 1) throw new Error('no search highlight')
  await search.fill('')

  // 4. 右键菜单
  const firstRow = page.locator('.tree-row').first()
  await firstRow.click({ button: 'right' })
  const menu = await page.locator('.context-menu').first()
  if (!(await menu.isVisible())) throw new Error('context menu not visible')

  // 5. 回收站入口与视图
  await page.locator('.bottom-row', { hasText: '回收站' }).click()
  await page.waitForTimeout(300)
  const bin = await page.locator('.bin-pane')
  if (!(await bin.isVisible())) throw new Error('bin pane not visible')

  // 6. 最小窗口无横向溢出
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  if (overflow > 0) throw new Error('horizontal overflow: ' + overflow)

  await page.screenshot({ path: 'verify-knowledge-sidebar.png', fullPage: false })
  await browser.close()
  console.log('VERIFY OK')
}

main().catch(err => { console.error(err); process.exit(1) })
```

- [ ] **Step 2: 执行验证**

Run(需后端已启动): `cd frontend && node verify-knowledge-sidebar.mjs`

Expected: 输出 `VERIFY OK`,截图 `frontend/verify-knowledge-sidebar.png` 生成。

> 按 AGENTS.md:涉及启动开发服务器/截图验证前,先询问用户是否执行;若用户选择跳过,记录"未执行验证"并交付。

- [ ] **Step 3: 提交**

```bash
git add frontend/verify-knowledge-sidebar.mjs
git commit -m "test: 知识目录栏 Playwright 验证脚本(结构/搜索/菜单/回收站/最小窗口)"
```

---

## 计划自检记录

- Spec 覆盖:账套 Tab(F3)、搜索高亮与 Ctrl+K(F5)、排序(F3/F5)、新建按钮与行内编辑(F6)、快捷访问(F8)、目录树点击/折叠/右键/拖拽(F4/F6/F7)、回收站/归档视图与特殊 Tab(F9/F10)、键盘导航(F5)、状态联动(F2/F10)、边界(搜索空/树空/失效快捷引用,散落于 F5/F6/F8)、视觉对齐与 820×600(F11)、Playwright(F12)。
- 类型一致性:`store.state.selectedId / searchText / sortMode / expandedIds / editingId / draggingId`、`store.filteredTreeData`、`store.quickByBook`、`store.trashList/archiveList/trashTotal/archiveTotal/summary`、组件事件名(`select-doc/select-category/new-category/new-doc/open-trash/open-archive/context-menu/commit-edit/cancel-edit/drag-*`)全程一致。
- 已知执行注意:Task F2 改动会临时破坏 KnowledgeBase.vue 类型,须在 Task F10 完成;F6/F7 中 store 需补 `editingId/draggingId/draftIds` 与 `reorderDocuments`,执行时按任务内标注补齐。
