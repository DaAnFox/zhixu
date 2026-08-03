import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import {
  ListKnowledgeCategories,
  ListAllKnowledgeDocuments,
  GetKnowledgeDocument,
  CreateKnowledgeCategory,
  RenameKnowledgeCategory,
  DeleteKnowledgeCategory,
  CreateKnowledgeDocument,
  UpdateKnowledgeDocument,
  DeleteKnowledgeDocument,
} from '../../wailsjs/go/main/App'

export interface Category {
  id: string
  name: string
  parentId?: string
  level: number
  sortOrder: number
}

export interface KnowledgeDoc {
  id: string
  categoryId: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export interface TabItem {
  docId: string
  title: string
  modified: boolean
}

export const useKnowledgeStore = defineStore('knowledge', () => {
  const categories = ref<Category[]>([])
  const documents = ref<KnowledgeDoc[]>([])
  const openTabs = ref<TabItem[]>([])
  const activeTabId = ref<string | null>(null)
  const selectedCategoryId = ref<string | null>(null)
  const loading = ref(false)

  const treeData = computed(() => {
    const map = new Map<string, any>()
    const roots: any[] = []

    // 创建分类节点，同时持有子分类和文档列表
    for (const cat of categories.value) {
      map.set(cat.id, { ...cat, type: 'category', children: [], docs: [] })
    }

    // 构建分类层级
    for (const cat of categories.value) {
      const node = map.get(cat.id)
      if (cat.parentId && map.has(cat.parentId)) {
        map.get(cat.parentId).children.push(node)
      } else {
        roots.push(node)
      }
    }

    // 将文档挂载到对应分类下
    for (const doc of documents.value) {
      const catNode = map.get(doc.categoryId)
      if (catNode) {
        catNode.docs.push({ ...doc, type: 'doc' })
      }
    }

    return roots
  })

  const currentDoc = computed(() => {
    if (!activeTabId.value) return null
    return documents.value.find(d => d.id === activeTabId.value) || null
  })

  const selectedCategory = computed(() => {
    if (!selectedCategoryId.value) return null
    return categories.value.find(c => c.id === selectedCategoryId.value) || null
  })

  async function loadCategories() {
    try {
      categories.value = (await ListKnowledgeCategories()) || []
    } catch (e) {
      console.error('Failed to load categories:', e)
      categories.value = []
    }
  }

  async function loadDocuments() {
    try {
      documents.value = (await ListAllKnowledgeDocuments()) || []
    } catch (e) {
      console.error('Failed to load documents:', e)
      documents.value = []
    }
  }

  /** 进行中的文档加载（按 docId 复用，防止并发重复请求与旧数据覆盖） */
  const inflightLoads = new Map<string, Promise<KnowledgeDoc | null>>()

  function loadDocContent(docId: string): Promise<KnowledgeDoc | null> {
    const existing = inflightLoads.get(docId)
    if (existing) return existing
    const p = (async () => {
      try {
        const doc = await GetKnowledgeDocument(docId)
        const idx = documents.value.findIndex(d => d.id === docId)
        if (idx >= 0) {
          documents.value[idx] = doc
        } else {
          documents.value.push(doc)
        }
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

  async function selectDocument(doc: KnowledgeDoc) {
    const existing = openTabs.value.find(t => t.docId === doc.id)
    if (existing) {
      existing.title = doc.title || existing.title
    } else {
      openTabs.value.push({
        docId: doc.id,
        title: doc.title,
        modified: false
      })
    }
    activeTabId.value = doc.id
    selectedCategoryId.value = doc.categoryId

    // 无条件加载完整内容：in-flight 复用避免并发重复请求，同时保证 content 最新
    await loadDocContent(doc.id)
  }

  function switchTab(docId: string) {
    activeTabId.value = docId
    const doc = documents.value.find(d => d.id === docId)
    if (doc) {
      selectedCategoryId.value = doc.categoryId
    }
  }

  function closeTab(docId: string) {
    const idx = openTabs.value.findIndex(t => t.docId === docId)
    openTabs.value.splice(idx, 1)
    if (activeTabId.value === docId) {
      activeTabId.value = openTabs.value.length > 0 
        ? openTabs.value[openTabs.value.length - 1].docId 
        : null
    }
  }

  async function saveDocument(docId: string, updates: { title?: string; content?: string }) {
    try {
      await UpdateKnowledgeDocument(docId, updates)
      const tab = openTabs.value.find(t => t.docId === docId)
      if (tab && updates.title) {
        tab.title = updates.title
      }
      if (tab) {
        tab.modified = false
      }
      const doc = documents.value.find(d => d.id === docId)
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
      const cat = await CreateKnowledgeCategory(name, parentId)
      if (!cat) throw new Error('后端返回空数据')
      categories.value.push(cat)
      return cat
    } catch (e) {
      console.error('Failed to create category:', e)
      throw e
    }
  }

  async function renameCategory(id: string, name: string) {
    try {
      await RenameKnowledgeCategory(id, name)
      const cat = categories.value.find(c => c.id === id)
      if (cat) cat.name = name
    } catch (e) {
      console.error('Failed to rename category:', e)
      throw e
    }
  }

  async function deleteCategory(id: string) {
    try {
      await DeleteKnowledgeCategory(id)
      categories.value = categories.value.filter(c => c.id !== id)
      const catDocs = documents.value.filter(d => d.categoryId === id)
      for (const d of catDocs) {
        openTabs.value = openTabs.value.filter(t => t.docId !== d.id)
      }
      documents.value = documents.value.filter(d => d.categoryId !== id)
      if (selectedCategoryId.value === id) {
        selectedCategoryId.value = null
      }
    } catch (e) {
      console.error('Failed to delete category:', e)
      throw e
    }
  }

  async function addDocument(categoryId: string, title: string = '无标题') {
    try {
      const doc = await CreateKnowledgeDocument(categoryId, title)
      if (!doc) throw new Error('后端返回空数据')
      documents.value.push(doc)
      selectedCategoryId.value = categoryId
      openTabs.value.push({
        docId: doc.id,
        title: doc.title,
        modified: false
      })
      activeTabId.value = doc.id
      return doc
    } catch (e) {
      console.error('Failed to create document:', e)
      throw e
    }
  }

  async function deleteDocument(id: string) {
    try {
      await DeleteKnowledgeDocument(id)
      documents.value = documents.value.filter(d => d.id !== id)
      openTabs.value = openTabs.value.filter(t => t.docId !== id)
      if (activeTabId.value === id) {
        activeTabId.value = openTabs.value.length > 0 
          ? openTabs.value[openTabs.value.length - 1].docId 
          : null
      }
    } catch (e) {
      console.error('Failed to delete document:', e)
      throw e
    }
  }

  /** 移动文档到其他分类（改目录） */
  async function moveDocument(docId: string, categoryId: string) {
    try {
      await UpdateKnowledgeDocument(docId, { categoryId })
      const doc = documents.value.find(d => d.id === docId)
      if (doc) doc.categoryId = categoryId
    } catch (e) {
      console.error('Failed to move document:', e)
      throw e
    }
  }

  function markModified(docId: string) {
    const tab = openTabs.value.find(t => t.docId === docId)
    if (tab) {
      tab.modified = true
    }
  }

  return {
    categories,
    documents,
    openTabs,
    activeTabId,
    selectedCategoryId,
    loading,
    treeData,
    currentDoc,
    selectedCategory,
    loadCategories,
    loadDocuments,
    loadDocContent,
    selectDocument,
    switchTab,
    closeTab,
    saveDocument,
    addCategory,
    renameCategory,
    deleteCategory,
    addDocument,
    deleteDocument,
    moveDocument,
    markModified,
  }
})
