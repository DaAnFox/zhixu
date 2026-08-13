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
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeBook,
  QuickAccessItem,
  TrashItem,
  KnowledgeSummary,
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

function emptyBookState(): BookState {
  return { selectedId: null, searchText: '', sortMode: 'default', expandedIds: new Set() }
}

export const useKnowledgeStore = defineStore('knowledge', () => {
  const currentBook = ref<KnowledgeBook>('work')
  const categoriesByBook = ref<Record<KnowledgeBook, KnowledgeCategory[]>>({work: [], study: [], life: []})
  const documentsByBook = ref<Record<KnowledgeBook, KnowledgeDocument[]>>({work: [], study: [], life: []})
  const openTabs = ref<TabItem[]>([])
  const activeTabId = ref<string | null>(null)
  const loading = ref(false)

  const bookState = ref<Record<KnowledgeBook, BookState>>({
    work: emptyBookState(),
    study: emptyBookState(),
    life: emptyBookState(),
  })
  const editingId = ref<string | null>(null)
  const draggingId = ref<string | null>(null)
  const draftIds = ref<Set<string>>(new Set())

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
    if (state.value.sortMode === 'name') {
      const sortByName = (a: any, b: any) => (a.name ?? a.title).localeCompare(b.name ?? b.title, 'zh-Hans-CN')
      const sortNode = (node: any) => {
        node.children.sort(sortByName)
        node.docs.sort(sortByName)
        node.children.forEach(sortNode)
        return node
      }
      roots.forEach(sortNode)
    }
    return roots
  })

  const filteredTreeData = computed(() => {
    const kw = state.value.searchText.trim().toLowerCase()
    if (!kw) return treeData.value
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
    return treeData.value.map(filterNode).filter(Boolean)
  })

  const currentDoc = computed(() => {
    if (!activeTabId.value) return null
    for (const book of ['work', 'study', 'life'] as KnowledgeBook[]) {
      const d = documentsByBook.value[book].find(doc => doc.id === activeTabId.value)
      if (d) return d
    }
    return null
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
        for (const book of ['work', 'study', 'life'] as KnowledgeBook[]) {
          const list = documentsByBook.value[book]
          const idx = list.findIndex(d => d.id === docId)
          if (idx >= 0) {
            list[idx] = doc
            return doc
          }
        }
        documentsByBook.value[currentBook.value].push(doc)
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
    const doc = currentDoc.value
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
      const doc = currentDoc.value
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
      if (!name) draftIds.value.add(cat.id)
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
      draftIds.value.delete(id)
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
      categoriesByBook.value[currentBook.value] = categoriesByBook.value[currentBook.value].filter(c => c.id !== id)
      documentsByBook.value[currentBook.value] = documentsByBook.value[currentBook.value]
        .filter(d => d.categoryId !== id)
      openTabs.value = openTabs.value.filter(t => documentsByBook.value[currentBook.value].some(d => d.id === t.docId))
      if (state.value.selectedId === id) state.value.selectedId = null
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
      if (!title) draftIds.value.add(doc.id)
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
      draftIds.value.delete(id)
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

  async function reorderDocuments(categoryId: string, ids: string[]) {
    await ReorderTree({book: currentBook.value, parentId: '', categoryId, ids})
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

  async function refreshSummary(book: KnowledgeBook = currentBook.value) {
    try {
      summary.value = await GetKnowledgeSummary(book)
    } catch (e) {
      console.error('Failed to load summary:', e)
    }
  }

  async function refreshQuickAccess(book: KnowledgeBook = currentBook.value) {
    try {
      quickByBook.value[book] = await ListQuickAccess(book)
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
    currentBook,
    categoriesByBook,
    documentsByBook,
    openTabs,
    activeTabId,
    loading,
    categories,
    documents,
    treeData,
    filteredTreeData,
    currentDoc,
    bookState,
    state,
    editingId,
    draggingId,
    draftIds,
    quickByBook,
    summary,
    trashList,
    archiveList,
    trashTotal,
    archiveTotal,
    loadCategories,
    loadDocuments,
    loadBook,
    setBook,
    loadDocContent,
    selectDocument,
    switchTab,
    closeTab,
    saveDocument,
    addCategory,
    renameCategory,
    moveCategory,
    deleteCategory,
    addDocument,
    deleteDocument,
    moveDocument,
    reorder,
    reorderDocuments,
    archiveItems,
    restoreTrash,
    purgeTrash,
    emptyTrash,
    refreshTrash,
    refreshArchive,
    refreshSummary,
    refreshQuickAccess,
    addQuickAccess,
    removeQuickAccess,
    markModified,
  }
})
