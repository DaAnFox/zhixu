/**
 * 浏览器 Mock 层（仅开发模式使用）
 *
 * 数据持久化到 localStorage，刷新不丢；提供 resetBrowserMock() 可手动清空。
 * 种子数据覆盖三层分类树 + 含标题/表格/代码块的多篇文档，用于完整验证
 * 知识树 / Tab / 大纲 / 反链 / 编辑器扩展能力。
 */
interface MockCategory {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
}
interface MockDocument {
  id: string
  categoryId: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}
interface MockNotebook {
  id: string
  name: string
  status: 'open' | 'closed'
  createdAt: string
  sortOrder: number
}
interface MockDiary {
  id: string
  notebookId: string
  date: string
  title: string
  content: string
  weather?: string
  mood?: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

interface MockProject {
  id: string
  name: string
  status: 'active' | 'closed'
  createdAt: string
  sortOrder: number
}

interface MockTask {
  id: string
  projectId: string
  name: string
  description: string
  status: string
  assignee?: string
  dueDate?: string
  priority: string
  followUps: {id: string, date: string, text: string}[]
  createdAt: string
  updatedAt: string
}

const STORAGE_KEY = 'zhixu-mock-data'

interface MockStore {
  categories: MockCategory[]
  documents: MockDocument[]
  notebooks: MockNotebook[]
  diaries: MockDiary[]
  projects: MockProject[]
  tasks: MockTask[]
}

// ── 持久化 ──
function loadStore(): MockStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const s = JSON.parse(raw)
      // 兼容旧数据：补充笔记字段
      if (!Array.isArray(s.notebooks)) s.notebooks = []
      if (!Array.isArray(s.diaries)) s.diaries = []
      if (!Array.isArray(s.projects)) s.projects = []
      if (!Array.isArray(s.tasks)) s.tasks = []
      return s
    }
  } catch {
    // 损坏数据忽略
  }
  return seedStore()
}

function saveStore(store: MockStore) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store))
  } catch {
    // 配额满等异常忽略
  }
}

// ── 种子数据 ──
function seedStore(): MockStore {
  const now = new Date().toISOString()
  const store: MockStore = {
    categories: [
      // 一级
      { id: 'cat-tech', name: '技术笔记', parentId: null, level: 1, sortOrder: 0 },
      { id: 'cat-product', name: '产品思考', parentId: null, level: 1, sortOrder: 1 },
      { id: 'cat-draft', name: '草稿箱', parentId: null, level: 1, sortOrder: 2 },
      // 二级 - 技术笔记
      { id: 'cat-frontend', name: '前端', parentId: 'cat-tech', level: 2, sortOrder: 0 },
      { id: 'cat-backend', name: '后端', parentId: 'cat-tech', level: 2, sortOrder: 1 },
      // 二级 - 产品思考
      { id: 'cat-ux', name: '用户体验', parentId: 'cat-product', level: 2, sortOrder: 0 },
    ],
    documents: [
      {
        id: 'doc-tiptap',
        categoryId: 'cat-frontend',
        title: 'Tiptap 扩展开发指南',
        content: `<h1>Tiptap 扩展开发指南</h1>
<p>Tiptap 是基于 ProseMirror 的富文本编辑器框架，扩展能力强大。</p>
<h2>核心概念</h2>
<p>扩展（Extension）是 Tiptap 的基本单元，分为三类：</p>
<ul>
<li><strong>Node</strong>：块级或行内节点，如段落、标题、图片</li>
<li><strong>Mark</strong>：行内标记，如粗体、斜体、链接</li>
<li><strong>Extension</strong>：纯逻辑扩展，如快捷键、输入规则</li>
</ul>
<h2>自定义节点示例</h2>
<pre><code class="language-typescript">import { Node, mergeAttributes } from '@tiptap/core'

export const CustomNode = Node.create({
  name: 'custom',
  group: 'block',
  content: 'inline*',
  parseHTML() {
    return [{ tag: 'div[data-custom]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-custom': '' }), 0]
  },
})</code></pre>
<h2>超长单行代码（应触发横向滚动）</h2>
<pre><code class="language-javascript">${'const veryLongVariableName = '.repeat(50)}"end"</code></pre>
<h2>表格能力</h2>
<table>
<tr><th>扩展名</th><th>类型</th><th>说明</th></tr>
<tr><td>Table</td><td>Node</td><td>表格容器</td></tr>
<tr><td>TableRow</td><td>Node</td><td>表格行</td></tr>
<tr><td>TableCell</td><td>Node</td><td>普通单元格</td></tr>
</table>
<h2>超多列宽表格（应触发横向滚动）</h2>
<table>
<tr>${Array.from({length: 25}, (_, i) => `<th>列${i+1}_长表头</th>`).join('')}</tr>
<tr>${Array.from({length: 25}, (_, i) => `<td>单元格内容_${i+1}_长文本</td>`).join('')}</tr>
<tr>${Array.from({length: 25}, (_, i) => `<td>数据_${i+1}</td>`).join('')}</tr>
</table>
<p>更多内容请参考 <a href="https://tiptap.dev">官方文档</a>。</p>`,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc-vue3',
        categoryId: 'cat-frontend',
        title: 'Vue 3 响应式原理',
        content: `<h1>Vue 3 响应式原理</h1>
<p>Vue 3 使用 Proxy 重写了响应式系统，相比 Vue 2 的 Object.defineProperty 有显著优势。</p>
<h2>reactive 与 ref</h2>
<p>reactive 用于对象，ref 用于原始值。ref 内部通过对象包装实现。</p>
<h3>示例</h3>
<pre><code class="language-typescript">import { ref, reactive, effect } from 'vue'

const count = ref(0)
const state = reactive({ name: 'Vue' })

effect(() => {
  console.log(count.value, state.name)
})</code></pre>
<p>响应式核心是依赖收集与触发更新。</p>`,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc-go-concurrency',
        categoryId: 'cat-backend',
        title: 'Go 并发模型',
        content: `<h1>Go 并发模型</h1>
<p>Go 通过 goroutine 和 channel 提供了简洁强大的并发原语。</p>
<h2>goroutine</h2>
<p>goroutine 是 Go 的轻量级线程，由运行时调度。</p>
<pre><code class="language-go">go func() {
    fmt.Println("hello from goroutine")
}()</code></pre>
<h2>channel</h2>
<p>channel 用于 goroutine 间通信，支持缓冲与无缓冲。</p>
<p>Do not communicate by sharing memory; instead, share memory by communicating.</p>`,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc-ux-principles',
        categoryId: 'cat-ux',
        title: '交互设计七大原则',
        content: `<h1>交互设计七大原则</h1>
<p>良好的交互设计应遵循以下原则：</p>
<h2>1. 可发现性</h2>
<p>用户能否发现可执行的操作？</p>
<h2>2. 反馈</h2>
<p>每个操作都应有明确的视觉或听觉反馈。</p>
<h2>3. 约束</h2>
<p>通过约束限制用户输入，减少错误。</p>
<h2>4. 映射</h2>
<p>控件与其效果之间的对应关系应自然直观。</p>
<h2>5. 一致性</h2>
<p>相似的元素应有一致的行为与外观。</p>
<h2>6. 防错</h2>
<p>设计应预防错误的发生。</p>
<h2>7. 容错</h2>
<p>错误发生后，应便于恢复。</p>`,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'doc-draft-1',
        categoryId: 'cat-draft',
        title: '未命名草稿',
        content: `<p>这是一篇草稿，用于验证空内容与编辑器占位符。</p>`,
        createdAt: now,
        updatedAt: now,
      },
    ],
    notebooks: [
      { id: 'nb-default', name: '默认笔记本', status: 'open', createdAt: now, sortOrder: 0 },
    ],
    diaries: [],
    projects: [],
    tasks: [],
  }
  saveStore(store)
  return store
}

// ── 内存缓存（启动时加载，操作时同步写回） ──
let store: MockStore = loadStore()

function persist() {
  saveStore(store)
}

function uuid() {
  return 'mock-' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

// ── Mock API（与 wailsjs/go/main/App.js 签名对齐） ──
const mockApp = {
  // === 知识分类 ===
  CreateKnowledgeCategory: (name: string, parentId: string | null) => {
    const level = parentId
      ? (store.categories.find(c => c.id === parentId)?.level || 0) + 1
      : 1
    const cat: MockCategory = {
      id: uuid(),
      name,
      parentId: parentId || null,
      level,
      sortOrder: store.categories.filter(c => c.parentId === (parentId || null)).length,
    }
    store.categories.push(cat)
    persist()
    return Promise.resolve({ ...cat })
  },
  ListKnowledgeCategories: () => Promise.resolve(store.categories.map(c => ({ ...c }))),
  RenameKnowledgeCategory: (id: string, name: string) => {
    const c = store.categories.find(x => x.id === id)
    if (c) c.name = name
    persist()
    return Promise.resolve()
  },
  UpdateCategorySortOrder: (id: string, sortOrder: number) => {
    const c = store.categories.find(x => x.id === id)
    if (c) c.sortOrder = sortOrder
    persist()
    return Promise.resolve()
  },
  DeleteKnowledgeCategory: (id: string) => {
    // 递归收集所有后代分类 ID
    const toDelete = new Set<string>([id])
    let changed = true
    while (changed) {
      changed = false
      for (const c of store.categories) {
        if (c.parentId && toDelete.has(c.parentId) && !toDelete.has(c.id)) {
          toDelete.add(c.id)
          changed = true
        }
      }
    }
    store.categories = store.categories.filter(c => !toDelete.has(c.id))
    // 同时删除这些分类下的文档
    store.documents = store.documents.filter(d => !toDelete.has(d.categoryId))
    persist()
    return Promise.resolve()
  },

  // === 知识文档 ===
  CreateKnowledgeDocument: (categoryId: string, title: string) => {
    const now = new Date().toISOString()
    const doc: MockDocument = {
      id: uuid(),
      categoryId,
      title,
      content: '',
      createdAt: now,
      updatedAt: now,
    }
    store.documents.push(doc)
    persist()
    return Promise.resolve({ ...doc })
  },
  ListKnowledgeDocuments: (categoryId: string) =>
    Promise.resolve(
      store.documents
        .filter(d => d.categoryId === categoryId)
        .map(d => ({ ...d }))
    ),
  ListAllKnowledgeDocuments: () =>
    // 模拟 Go 后端：树视图不返回 content 字段
    Promise.resolve(store.documents.map(d => ({ ...d, content: '' }))),
  GetKnowledgeDocument: (id: string) => {
    const doc = store.documents.find(d => d.id === id)
    if (!doc) return Promise.reject(new Error('document not found: ' + id))
    return Promise.resolve({ ...doc })
  },
  UpdateKnowledgeDocument: (id: string, updates: Record<string, any>) => {
    const doc = store.documents.find(d => d.id === id)
    if (doc) {
      if (updates.title !== undefined) doc.title = updates.title
      if (updates.content !== undefined) doc.content = updates.content
      doc.updatedAt = new Date().toISOString()
    }
    persist()
    return Promise.resolve()
  },
  DeleteKnowledgeDocument: (id: string) => {
    const idx = store.documents.findIndex(d => d.id === id)
    if (idx >= 0) store.documents.splice(idx, 1)
    persist()
    return Promise.resolve()
  },

  // === 反向链接（mock 简化：返回空） ===
  AddBacklink: () => Promise.resolve(),
  ListBacklinks: () => Promise.resolve([]),

  // === 设置（模拟后端 settings 表，localStorage 持久化） ===
  GetSetting: (key: string) => {
    try {
      const raw = localStorage.getItem('zhixu-settings-data')
      if (!raw) return Promise.resolve('')
      const map = JSON.parse(raw)
      return Promise.resolve(map[key] || '')
    } catch {
      return Promise.resolve('')
    }
  },
  SetSetting: (key: string, value: string) => {
    try {
      const raw = localStorage.getItem('zhixu-settings-data')
      const map = raw ? JSON.parse(raw) : {}
      map[key] = value
      localStorage.setItem('zhixu-settings-data', JSON.stringify(map))
    } catch {
      // 忽略存储异常
    }
    return Promise.resolve()
  },

  // === TODO 模块 ===
  ListProjects: () => Promise.resolve(store.projects.map(p => ({ ...p }))),
  CreateProject: (name: string) => {
    const now = new Date().toISOString()
    const p: MockProject = { id: uuid(), name, status: 'active', createdAt: now, sortOrder: store.projects.length }
    store.projects.push(p)
    saveStore(store)
    return Promise.resolve({ ...p })
  },
  UpdateProjectStatus: (id: string, status: string) => {
    const p = store.projects.find(x => x.id === id)
    if (p) { p.status = status as 'active' | 'closed'; saveStore(store) }
    return Promise.resolve()
  },
  RenameProject: (id: string, name: string) => {
    const p = store.projects.find(x => x.id === id)
    if (p) { p.name = name; saveStore(store) }
    return Promise.resolve()
  },
  DeleteProject: (id: string) => {
    store.projects = store.projects.filter(p => p.id !== id)
    store.tasks = store.tasks.filter(t => t.projectId !== id)
    saveStore(store)
    return Promise.resolve()
  },
  CreateTask: (projectId: string, name: string) => {
    const now = new Date().toISOString()
    const t: MockTask = {
      id: uuid(), projectId, name, description: '', status: 'todo',
      priority: 'medium', followUps: [], createdAt: now, updatedAt: now,
    }
    store.tasks.push(t)
    saveStore(store)
    return Promise.resolve({ ...t })
  },
  ListTasks: (projectId: string) => Promise.resolve(store.tasks.filter(t => t.projectId === projectId).map(t => ({ ...t }))),
  UpdateTask: (id: string, updates: Record<string, unknown>) => {
    const t = store.tasks.find(x => x.id === id)
    if (t) { Object.assign(t, updates, { updatedAt: new Date().toISOString() }); saveStore(store) }
    return Promise.resolve()
  },
  DeleteTask: (id: string) => {
    store.tasks = store.tasks.filter(t => t.id !== id)
    saveStore(store)
    return Promise.resolve()
  },
  AddFollowUp: (taskId: string, date: string, text: string) => {
    const t = store.tasks.find(x => x.id === taskId)
    const f = { id: uuid(), date, text }
    if (t) { t.followUps = [f, ...(t.followUps || [])]; saveStore(store) }
    return Promise.resolve(f)
  },
  CreateNotebook: (name: string) => {
    const nb: MockNotebook = { id: uuid(), name, status: 'open', createdAt: new Date().toISOString(), sortOrder: store.notebooks.length }
    store.notebooks.push(nb)
    saveStore(store)
    return Promise.resolve({ ...nb })
  },
  ListNotebooks: () => Promise.resolve(store.notebooks.filter(n => n.status === 'open').map(n => ({ ...n }))),
  UpdateNotebookStatus: (id: string, status: 'open' | 'closed') => {
    const nb = store.notebooks.find(n => n.id === id)
    if (nb) { nb.status = status; saveStore(store) }
    return Promise.resolve()
  },
  RenameNotebook: (id: string, name: string) => {
    const nb = store.notebooks.find(n => n.id === id)
    if (nb) { nb.name = name; saveStore(store) }
    return Promise.resolve()
  },
  DeleteNotebook: (id: string) => {
    store.notebooks = store.notebooks.filter(n => n.id !== id)
    store.diaries = store.diaries.filter(d => d.notebookId !== id)
    saveStore(store)
    return Promise.resolve()
  },
  GetOrCreateDiary: (notebookId: string, date: string) => {
    let d = store.diaries.find(x => x.notebookId === notebookId && x.date === date)
    if (!d) {
      const now = new Date().toISOString()
      d = { id: uuid(), notebookId, date, title: '', content: '', tags: [], createdAt: now, updatedAt: now }
      store.diaries.push(d)
      saveStore(store)
    }
    return Promise.resolve({ ...d })
  },
  FindDiary: (notebookId: string, date: string) => {
    const d = store.diaries.find(x => x.notebookId === notebookId && x.date === date)
    return Promise.resolve(d ? { ...d } : null)
  },
  CreateDiary: (notebookId: string, date: string, title: string) => {
    const now = new Date().toISOString()
    const d = { id: uuid(), notebookId, date, title: title || '', content: '', tags: [], createdAt: now, updatedAt: now }
    store.diaries.push(d)
    saveStore(store)
    return Promise.resolve({ ...d })
  },
  CleanEmptyDiaries: (notebookId: string) => {
    const today = new Date().toISOString().slice(0, 10)
    function stripHtml(html: string) {
      const div = document.createElement('div')
      div.innerHTML = html
      return (div.textContent || '').trim()
    }
    const before = store.diaries.length
    store.diaries = store.diaries.filter(d => !(d.notebookId === notebookId && d.date < today && stripHtml(d.content || '') === ''))
    if (store.diaries.length !== before) saveStore(store)
    return Promise.resolve(before - store.diaries.length)
  },
  CleanAllEmptyDiaries: () => {
    const today = new Date().toISOString().slice(0, 10)
    function stripHtml(html: string) {
      const div = document.createElement('div')
      div.innerHTML = html
      return (div.textContent || '').trim()
    }
    const before = store.diaries.length
    store.diaries = store.diaries.filter(d => !(d.date < today && stripHtml(d.content || '') === ''))
    if (store.diaries.length !== before) saveStore(store)
    return Promise.resolve()
  },
  UpdateDiary: (id: string, updates: Record<string, unknown>) => {
    const d = store.diaries.find(x => x.id === id)
    if (d) { Object.assign(d, updates, { updatedAt: new Date().toISOString() }); saveStore(store) }
    return Promise.resolve()
  },
  DeleteDiary: (id: string) => {
    store.diaries = store.diaries.filter(d => d.id !== id)
    saveStore(store)
    return Promise.resolve()
  },
  ListDiariesByNotebook: (notebookId: string) => Promise.resolve(store.diaries.filter(d => d.notebookId === notebookId).map(d => ({ ...d }))),
  ListDiariesByTag: (notebookId: string, tag: string) => Promise.resolve(store.diaries.filter(d => d.notebookId === notebookId && d.tags.includes(tag)).map(d => ({ ...d }))),
  ListDiaryDates: (notebookId: string) => Promise.resolve(store.diaries.filter(d => d.notebookId === notebookId).map(d => d.date)),
  AddDiaryTag: (notebookId: string, name: string) => {
    for (const d of store.diaries) {
      if (d.notebookId === notebookId && !d.tags.includes(name)) d.tags.push(name)
    }
    saveStore(store)
    return Promise.resolve()
  },
  RemoveDiaryTag: (notebookId: string, name: string) => {
    for (const d of store.diaries) {
      if (d.notebookId === notebookId) d.tags = d.tags.filter(t => t !== name)
    }
    saveStore(store)
    return Promise.resolve()
  },
  ListDiaryTags: (notebookId: string) => {
    const tags = new Set<string>()
    for (const d of store.diaries) {
      if (d.notebookId === notebookId) for (const t of d.tags) tags.add(t)
    }
    return Promise.resolve(Array.from(tags))
  },
}

export function setupBrowserMock() {
  if (typeof window === 'undefined' || (window as any).go) return
  // 首次进入确保 store 已初始化（loadStore 内部会调 seedStore）
  store = loadStore()
  ;(window as any).go = { main: { App: mockApp } }
  console.log(
    `[browser-mock] 已注入，数据：${store.categories.length} 分类 / ${store.documents.length} 文档`
  )
}

/**
 * 清空 mock 数据并重新播种（开发调试用，可在浏览器控制台调用）。
 */
export function resetBrowserMock() {
  localStorage.removeItem(STORAGE_KEY)
  store = seedStore()
  console.log('[browser-mock] 已重置为种子数据')
}
