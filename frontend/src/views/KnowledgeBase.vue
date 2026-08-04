<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick, onErrorCaptured, onUnmounted } from 'vue'
import { useKnowledgeStore } from '../stores/knowledge'
import { useSettingsStore } from '../stores/settings'
import { toolbarOptions } from '../config/settings-schema'
import { registerAction, unregisterAction, loadEngineShortcuts } from '../utils/shortcut-manager'
import { YuqueRichText } from 'yuque-editor-core/vue'
import type { YuqueEditorRef, UploadResult } from 'yuque-editor-core/editor'
import FloatToolbar from '../components/FloatToolbar.vue'
import {
  FileAddOutlined,
  SearchOutlined,
  EditOutlined,
  DeleteOutlined,
  FolderOutlined,
  FolderAddOutlined,
  FileOutlined,
} from '@ant-design/icons-vue'

const store = useKnowledgeStore()
const settings = useSettingsStore()

/** 按设置生成隐藏工具栏按钮的 CSS 规则（限定在引擎编辑器容器内） */
const toolbarHideStyle = computed(() => {
  const hidden = new Set(settings.listFor('knowledge', 'toolbarHidden'))
  const rules = toolbarOptions
    .filter(o => hidden.has(o.name))
    .map(o => `.ne-editor ${o.cssSelector} { display: none !important; }`)
  return rules.length ? rules.join('\n') : ''
})

/** 暗黑模式（引擎级设置） */
const editorDarkMode = computed(() => settings.getValue('knowledge', 'darkMode') === 'true')

/** 默认字号（引擎级设置，12-40） */
const editorFontSize = computed(() => {
  const v = Number(settings.getValue('knowledge', 'defaultFontSize'))
  return v >= 12 && v <= 40 ? v : 15
})

/** 选中文字浮动工具栏开关（默认开启） */
const floatToolbarEnabled = computed(() => settings.getValue('knowledge', 'floatToolbar') !== 'false')

/** 注入/更新隐藏工具栏按钮的样式（Vue 模板不允许 <style> 标签，用 JS 维护） */
let toolbarHideStyleEl: HTMLStyleElement | null = null
function applyToolbarHide() {
  const css = toolbarHideStyle.value
  if (!css) {
    toolbarHideStyleEl?.remove()
    toolbarHideStyleEl = null
    return
  }
  if (!toolbarHideStyleEl) {
    toolbarHideStyleEl = document.createElement('style')
    toolbarHideStyleEl.dataset.toolbarHide = '1'
    document.head.appendChild(toolbarHideStyleEl)
  }
  toolbarHideStyleEl.textContent = css
}
watch(toolbarHideStyle, applyToolbarHide)

/** 为 slash 弹窗设置组件过滤钩子（读取实时隐藏清单，下次打开菜单即生效） */
function applySlashFilter() {
  const editor = (document.querySelector('.ne-editor') as any)?.editor
  const sl = editor?._option?.slash
  if (!sl) return
  // filterOption 是原型 getter，直接赋值会被忽略；真实存储在内部 _option 上
  const inner = (sl._option || sl) as any
  if (typeof inner.filterOption !== 'function') return
  inner.filterOption = (config: any) => {
    if (!config || !Array.isArray(config.groups)) return config
    const hidden = new Set(settings.listFor('knowledge', 'slashHidden'))
    return {
      ...config,
      groups: config.groups
        .map((g: any) => ({
          ...g,
          items: (g.items || []).filter((it: any) => !hidden.has(it?.name)),
        }))
        .filter((g: any) => (g.items || []).length > 0),
    }
  }
}

/** 应用编辑器排版风格与段落间距（经典优雅/传统紧凑、默认/宽松） */
function applyTypography(retry = 0) {
  const editor = (document.querySelector('.ne-editor') as any)?.editor
  const kernel = editor?.kernel
  const svc = kernel?._$services?.ITypographyKernelService
  if (!svc) {
    // 编辑器内核服务可能晚于 onLoad 就绪，最多重试 3 次
    if (retry < 3) setTimeout(() => applyTypography(retry + 1), 500)
    return
  }
  const t = settings.getValue('knowledge', 'typography')
  if (t && typeof svc.setTypography === 'function') {
    try {
      svc.setTypography(t)
    } catch (e) {
      console.error('setTypography failed:', e)
    }
  }
  const ps = settings.getValue('knowledge', 'paragraphSpacing')
  if (ps && typeof svc.setParagraphSpacing === 'function') {
    try {
      svc.setParagraphSpacing(ps)
    } catch (e) {
      console.error('setParagraphSpacing failed:', e)
    }
  }
}

/** 应用引擎级功能开关：全屏 */
function applyEngineOptions() {
  const editor = (document.querySelector('.ne-editor') as any)?.editor
  if (!editor?._option) return
  const fs = editor._option.fullscreen?._option
  if (fs) {
    fs.enable = settings.getValue('knowledge', 'fullscreen') === 'true'
  }
}

onErrorCaptured((err) => {
  console.error('组件渲染错误:', err)
  return false
})

const searchKeyword = ref('')
const isSearching = computed(() => searchKeyword.value.length > 0)

const editorRef = ref<YuqueEditorRef | null>(null)
const editorContent = ref('')
const docTitle = ref('')
const isEditorLoading = ref(true)

/**
 * 待注入编辑器的内容暂存
 *
 * 背景：YuqueRichText 组件用 :key="activeTabId" 强制在切换 tab 时重建。
 * 重建流程是异步的（createYuqueEditor 返回 Promise）：
 *   1. selectDocument 改变 activeTabId → 触发 :key 变化 → 组件销毁重建
 *   2. 新组件 onMounted → init() → createYuqueEditor({ value: props.value })
 *   3. 但此时 props.value 还是空（editorContent 还没更新）
 *   4. 之后 editorContent 更新触发 watch，但 watch 中 if(!api) return，api 还没就绪
 *   5. 内容永远丢失，编辑器保持空白
 *
 * 修复：先用 pendingContent 暂存内容，等 onLoad 触发后（api 已就绪）主动调用 setContent
 */
const pendingContent = ref<string | null>(null)

/**
 * 待注入定时器句柄（修复 tab 快速切换内容串文档）
 *
 * 历史坑：handleEditorLoad 用 setTimeout(400ms) 注入 pendingContent，但定时器
 * 没有归属校验——快速来回切换标签时，旧文档的定时器仍会执行，而 editorRef
 * 已指向新组件 → 旧内容被注入新文档（"内容覆盖重复"）。
 * 修复：切换/关闭/新建前统一 clearInjectTimer()，旧定时器不再有机会执行。
 */
let injectTimer: ReturnType<typeof setTimeout> | null = null

/** 清理待注入定时器与暂存内容（切换 tab / 关闭 / 新建前调用） */
function clearInjectTimer() {
  if (injectTimer) {
    clearTimeout(injectTimer)
    injectTimer = null
  }
  pendingContent.value = null
}

/**
 * 切换中标志：切换文档时清空 editorContent 会触发防抖 watch，
 * 若不屏蔽会记录"空内容快照"，随后被 flush 落盘 → 覆盖真实内容。
 * 切换开始置 true，注入完成（或超时）后置 false。
 */
const isSwitching = ref(false)

/**
 * 切换序号：selectDocument / switchTabWithFlush 是异步流程，
 * 快速连续切换时后完成的旧调用可能覆盖新文档的 pendingContent/docTitle。
 * 每次切换递增序号，异步恢复后校验：过期结果直接丢弃。
 */
let switchSeq = 0

/**
 * 编辑器是否已加载（onLoad 已触发）。
 * 竞态场景：极速切换时，目标文档内容（pendingContent）可能在编辑器 onLoad
 * 之后才就绪——此时不能只等 onLoad 注入，需要在内容就绪后主动触发注入。
 */
let editorLoaded = false

/**
 * 空段落占位符（Placeholder）：光标位于空段落时显示的"输入 / 唤起更多"引导。
 * 实现要点：
 *  - 仅视觉层：absolute 定位的 span，pointer-events:none / user-select:none，
 *    不拦截点击、不可选中，输入任意字符或光标离开段落即隐藏。
 *  - 位置跟随光标所在空段落（随滚动容器滚动）。
 */
const showEmptyPlaceholder = ref(false)
const placeholderLeft = ref<number | null>(null)
const placeholderTop = ref<number | null>(null)

/** 获取光标所在的块级内容元素（段落/标题/列表项等） */
function getCaretBlock(): Element | null {
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return null
  const container = sel.getRangeAt(0).startContainer
  const engine = document.querySelector('.ne-engine')
  if (!engine || !engine.contains(container)) return null

  const startEl: Element | null = container.nodeType === Node.ELEMENT_NODE
    ? (container as Element)
    : container.parentElement
  if (!startEl) return null

  // 光标 anchor 落在引擎根容器：视为位于文档首个块
  if (startEl === engine) {
    return engine.firstElementChild || null
  }

  let block = startEl.closest('ne-p, ne-h1, ne-h2, ne-h3, ne-h4, ne-h5, ne-h6, ne-li, [data-block]')
  if (!block) {
    // 空文档/空段落：块可能是引擎直接子元素（如 SPAN.ne-b-filler）
    block = Array.from(engine.children).find(el => el === startEl || el.contains(startEl)) || null
  }
  return block || null
}

/** 更新占位符：仅当光标位于空段落时显示，并定位到该段落 */
function updateEmptyPlaceholder() {
  // 切换/注入未完成时不判断（避免瞬时误判）
  if (isSwitching.value) return
  const block = getCaretBlock()
  const empty = !!block && (block.textContent || '').trim() === ''
  showEmptyPlaceholder.value = empty
  if (empty && block) {
    const wrap = document.querySelector('.editor-scroll-wrap')
    if (wrap) {
      const wr = wrap.getBoundingClientRect()
      // 以段落内第一个文本行（filler/br）作为垂直对齐基准，
      // 避免占位符文字相对段落整体居中而偏离光标所在行
      const lineEl = block.querySelector('br, [class*="filler"]') || block
      const lr = lineEl.getBoundingClientRect()
      placeholderLeft.value = Math.round(block.getBoundingClientRect().x - wr.x)
      placeholderTop.value = Math.round(lr.y - wr.y)
    }
  }
}

/**
 * 列表末尾的"空列表项"中输入 / 时，自动转成普通段落再输入 /，
 * 保证 slash 快捷插入面板正常弹出（引擎仅在段落内触发 slash）。
 */
function handleSlashInList(e: KeyboardEvent) {
  if (e.key !== '/' || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return
  const target = e.target as HTMLElement | null
  const engine = document.querySelector('.ne-engine')
  if (!engine || !target || !engine.contains(target)) return
  const block = getCaretBlock()
  if (!block) return
  const tag = block.tagName.toLowerCase()
  const isListItem = tag.includes('oli') || tag.includes('ul') || tag.includes('li')
  if (!isListItem) return
  // 列表项文本可能包含引擎渲染的序号，取内容容器（.ne-oli-content）判断是否真正为空
  const contentEl = (block as Element).querySelector('.ne-oli-content, ne-oli-c') || block
  if ((contentEl.textContent || '').trim() !== '') return
  // 不拦截默认输入：先同步转段落，/ 会自然输入到转换后的段落，引擎即可触发 slash
  try {
    editorRef.value?.setParagraphStyle('p')
  } catch (err) {
    console.error('[Editor] 空列表项转段落失败:', err)
  }
}

/** 引擎实际滚动容器引用（滚动发生在 .ne-editor-wrap 内部，外层容器不滚动） */
let scrollContainer: HTMLElement | null = null

/** 查找引擎实际滚动容器：优先 .ne-editor-wrap，兜底找 .editor-scroll-wrap 内首个可滚动元素 */
function findScroller(): HTMLElement | null {
  const direct = document.querySelector<HTMLElement>('.ne-editor-wrap')
  if (direct) return direct
  const wrap = document.querySelector('.editor-scroll-wrap')
  if (!wrap) return null
  for (const el of Array.from(wrap.querySelectorAll<HTMLElement>('*'))) {
    const style = getComputedStyle(el)
    if (style.overflowY === 'auto' || style.overflowY === 'scroll') return el
  }
  return null
}

/** 绑定滚动跟踪：滚动时重算占位符位置，使其始终贴合光标所在段落 */
function bindScrollTracking() {
  unbindScrollTracking()
  scrollContainer = findScroller()
  if (scrollContainer) {
    scrollContainer.addEventListener('scroll', updateEmptyPlaceholder, { passive: true })
  }
}

/** 解绑滚动跟踪（组件卸载/重建时清理，防监听泄漏） */
function unbindScrollTracking() {
  if (scrollContainer) {
    scrollContainer.removeEventListener('scroll', updateEmptyPlaceholder)
    scrollContainer = null
  }
}

/**
 * 防抖保存快照（修复 tab 切换竞态）
 *
 * 历史坑：saveCurrentDoc() 在定时器触发时读取【当前】store.currentDoc +
 * editorContent。切换 tab 后两者已指向新文档 → 旧文档修改丢失、新文档被写错内容。
 * 修复：内容变化时捕获当时快照（docId+content+title），切换前主动 flush。
 */
let saveTimer: ReturnType<typeof setTimeout> | null = null
let pendingSave: { docId: string; content: string; title: string } | null = null

/** 立即保存未落盘的修改（切换 tab / 关闭 / 新建前调用） */
function flushPendingSave() {
  if (pendingSave) {
    const { docId, content, title } = pendingSave
    pendingSave = null
    store.saveDocument(docId, { title, content }).catch(e => {
      console.error('[Editor] 防抖保存失败:', e)
    })
  }
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
}

/** 包装 tab 切换：先保存未落盘修改，清理待注入定时器，再切文档并加载目标内容 */
async function switchTabWithFlush(docId: string) {
  flushPendingSave()
  clearInjectTimer() // 清理旧注入定时器 + 暂存内容（防止旧定时器把内容注入新组件）
  const seq = ++switchSeq
  isSwitching.value = true
  // 重置编辑器状态并暂存目标文档内容（对齐 selectDocument 逻辑，防止内容串号）
  const doc = store.documents.find(d => d.id === docId)
  editorContent.value = ''
  docTitle.value = doc?.title || ''
  store.switchTab(docId)
  isEditorLoading.value = true
  // 列表数据不含 content，异步加载完整内容后再注入
  if (doc && !doc.content) {
    await store.loadDocContent(docId)
  }
  // 切换期间又有新操作则丢弃过期结果，防止串号
  if (seq !== switchSeq) return
  const full = store.currentDoc
  pendingContent.value = full?.content || ''
  // 若编辑器已完成加载（onLoad 早于内容就绪），主动触发注入
  if (editorLoaded) tryInjectPending()
}

/** 包装 tab 关闭：先保存未落盘修改，清理待注入定时器，再关闭 */
function closeTabWithFlush(docId: string) {
  flushPendingSave()
  clearInjectTimer()
  store.closeTab(docId)
}

/** ── tab 溢出下拉收纳 ── */
const tabsBarRef = ref<HTMLElement | null>(null)
const overflowTabIds = ref<string[]>([])
const hiddenTabs = computed(() => store.openTabs.filter(t => overflowTabIds.value.includes(t.docId)))

/** 计算可见标签：按容器宽度顺序填充，放不下的收进下拉 */
function updateVisibleTabs() {
  const bar = tabsBarRef.value
  if (!bar) return
  const tabs = Array.from(bar.querySelectorAll('.tab')) as HTMLElement[]
  const maxW = bar.clientWidth
  const hidden: string[] = []
  let used = 0
  tabs.forEach((el, i) => {
    if (used + el.offsetWidth <= maxW - 48) {
      used += el.offsetWidth + 4
    } else {
      hidden.push(store.openTabs[i]?.docId || '')
    }
  })
  overflowTabIds.value = hidden
}

/** 点击下拉中的隐藏标签 → 切换到对应文档 */
function handleOverflowTabClick({ key }: { key: string }) {
  switchTabWithFlush(key)
}

watch(() => store.openTabs.length, () => nextTick(updateVisibleTabs))
watch(() => store.activeTabId, () => nextTick(updateVisibleTabs))

const expandedKeys = ref<Set<string>>(new Set())
const showNewCatModal = ref(false)
const newCatName = ref('')

/** 文档移动弹窗状态 */
const showMoveDocModal = ref(false)
const moveTargetDoc = ref<any>(null)
const moveTargetCatId = ref<string>('')
/** 分类树（仅分类节点，供移动弹窗选择目标目录） */
const moveTreeData = computed(() => {
  function toTree(node: any): any {
    return {
      title: node.name,
      key: node.id,
      children: (node.children || []).map(toTree),
    }
  }
  return store.treeData.map(toTree)
})

/** 确认移动文档到目标分类 */
async function confirmMoveDoc() {
  if (!moveTargetDoc.value || !moveTargetCatId.value) return
  const doc = moveTargetDoc.value
  showMoveDocModal.value = false
  try {
    await store.moveDocument(doc.id, moveTargetCatId.value)
  } catch (e) {
    console.error('移动文档失败:', e)
    alert('移动失败: ' + (e instanceof Error ? e.message : String(e)))
  }
}

/** 大纲数据 - 从编辑器内容解析 */
interface OutlineItem {
  level: number
  text: string
  id: string
}
const outlineItems = ref<OutlineItem[]>([])
const outlineRef = ref<HTMLElement | null>(null)

/** 解析编辑器内容中的标题结构 */
function parseOutline() {
  if (!editorRef.value || !editorRef.value.getContent) return
  try {
    const html = editorContent.value
    if (!html) {
      outlineItems.value = []
      return
    }
    const parser = new DOMParser()
    const doc = parser.parseFromString(html, 'text/html')
    const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6')
    const items: OutlineItem[] = []
    headings.forEach((h, idx) => {
      const level = parseInt(h.tagName.substring(1))
      items.push({
        level,
        text: (h.textContent || '').trim(),
        id: `heading-${idx}`
      })
    })
    outlineItems.value = items
  } catch {
    outlineItems.value = []
  }
}

/** 滚动到指定标题，并把光标移动到标题段落末尾 */
function scrollToHeading(item: OutlineItem) {
  if (!editorRef.value) return
  const engine = document.querySelector('.ne-editor .ne-engine')
  if (!engine) return
  // yuque-editor-core 将标题渲染为自定义元素 ne-h1 / ne-h2 ... 而非标准 h1/h2
  const headingEls = engine.querySelectorAll('ne-h1, ne-h2, ne-h3, ne-h4, ne-h5, ne-h6')
  const idx = parseInt(item.id.replace('heading-', ''))
  if (headingEls[idx]) {
    headingEls[idx].scrollIntoView({ behavior: 'smooth', block: 'center' })
    // 光标移动到标题段落末尾（DOM Selection → 引擎 selectionchange 同步）
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(headingEls[idx])
      range.collapse(false)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }
}

const contextMenu = ref<{ visible: boolean; x: number; y: number; node: any; type: 'category' | 'doc' }>({
  visible: false, x: 0, y: 0, node: null, type: 'category'
})

const filteredDocs = computed(() => {
  if (!isSearching.value) return []
  const kw = searchKeyword.value.toLowerCase()
  return store.documents.filter(d => d.title.toLowerCase().includes(kw))
})

function toggleExpand(id: string) {
  if (expandedKeys.value.has(id)) {
    expandedKeys.value.delete(id)
  } else {
    expandedKeys.value.add(id)
  }
}

function isExpanded(id: string) {
  return expandedKeys.value.has(id)
}

function handleCategoryClick(node: any) {
  toggleExpand(node.id)
  store.selectedCategoryId = node.id
}

/** 判断分类节点是否有内容（子分类或文档） */
function hasContent(node: any): boolean {
  return (node.children && node.children.length > 0) || (node.docs && node.docs.length > 0)
}

async function selectDocument(doc: any) {
  searchKeyword.value = ''
  const seq = ++switchSeq

  // 先保存当前文档的未落盘修改，再切换（防抖保存竞态修复）
  flushPendingSave()
  // 清理旧注入定时器（快速切换时防止旧内容注入新组件）
  clearInjectTimer()
  isSwitching.value = true

  // 清空 editorContent 避免新组件用旧内容初始化
  editorContent.value = ''

  // store.selectDocument 会切换 activeTabId（触发 :key 变化导致组件重建）
  // 同时若 doc.content 为空（ListAllKnowledgeDocuments 不返回 content），会调用 loadDocContent 加载完整内容
  await store.selectDocument(doc)

  // 若期间用户又切换了其他文档，丢弃本次过期结果，防止串号
  if (seq !== switchSeq) return

  // store.selectDocument 后 store.currentDoc 才是完整内容（loadDocContent 已写入）
  const fullDoc = store.currentDoc
  // 暂存待加载内容，等编辑器 onLoad 触发后（api 已就绪）主动注入
  pendingContent.value = fullDoc?.content || ''
  // 若编辑器已完成加载（onLoad 早于内容就绪），主动触发注入
  if (editorLoaded) tryInjectPending()

  docTitle.value = fullDoc?.title || doc.title
  isEditorLoading.value = true

  // 超时兜底：8 秒后自动关闭 loading，防止 onLoad 未触发时卡死
  setTimeout(() => {
    if (isEditorLoading.value) {
      isEditorLoading.value = false
      isSwitching.value = false
      console.warn('[Editor] loading 超时，强制关闭')
    }
  }, 8000)
}

function handleEditorChange(value: string) {
  editorContent.value = value
  updateEmptyPlaceholder()
  store.markModified(store.activeTabId!)
  parseOutline()
}

/** 编辑器：渐进滚动到文档末尾（引擎分区渲染对瞬跳不友好，逐步滚动触发挂载） */
function scrollToEditorEnd() {
  const container = document.querySelector('.editor-scroll-wrap') as HTMLElement | null
  if (!container) return
  const start = container.scrollTop
  const end = container.scrollHeight - container.clientHeight
  const duration = 300
  const startTime = performance.now()
  const step = (now: number) => {
    const t = Math.min((now - startTime) / duration, 1)
    container.scrollTop = start + (end - start) * (1 - (1 - t) * (1 - t))
    if (t < 1) {
      requestAnimationFrame(step)
    } else {
      // 滚动结束后设置光标到文档末尾（DOM Selection → 引擎同步）
      setTimeout(() => {
        const engine = document.querySelector('.ne-engine')
        if (engine) {
          const sel = window.getSelection()
          const range = document.createRange()
          range.selectNodeContents(engine)
          range.collapse(false)
          sel?.removeAllRanges()
          sel?.addRange(range)
        }
      }, 80)
    }
  }
  requestAnimationFrame(step)
}

/** 编辑器：全选（引擎 selectAll，模型同步） */
function selectAllInEditor() {
  editorRef.value?.selectAll()
}

/** 尝试注入待加载内容（编辑器 api 就绪后由 onLoad 调用；内容就绪后由切换流程调用） */
function tryInjectPending() {
  if (pendingContent.value === null) return
  const content = pendingContent.value
  pendingContent.value = null
  if (injectTimer) clearTimeout(injectTimer)
  // 编辑器 onLoad 触发时，yuque-editor-core 的 vue 组件内部 api 还未赋值
  // 所以不能用 editorRef.value.setContent 立即注入，需要等下一个事件循环
  injectTimer = setTimeout(() => {
    injectTimer = null
    try {
      if (editorRef.value && typeof editorRef.value.setContent === 'function') {
        editorRef.value.setContent(content, 'text/html')
        editorContent.value = content
        isSwitching.value = false
        updateEmptyPlaceholder()
        setTimeout(parseOutline, 200)

        // 自动聚焦到第一个正文段落开头，保证工具栏快捷插入（insert-card）可用
        setTimeout(() => {
          const engine = document.querySelector('.ne-engine')
          const firstP = engine?.querySelector('ne-p')
          if (firstP) {
            const range = document.createRange()
            range.selectNodeContents(firstP)
            range.collapse(true)
            const sel = window.getSelection()
            sel?.removeAllRanges()
            sel?.addRange(range)
            firstP.scrollIntoView({ block: 'nearest' })
          } else {
            editorRef.value?.focusToStart()
          }
          updateEmptyPlaceholder()
        }, 300)
      } else {
        console.error('[Editor] editorRef 未就绪，重新入队 pendingContent')
        pendingContent.value = content
      }
    } catch (e) {
      console.error('[Editor] 注入内容失败:', e)
      pendingContent.value = content
    }
  }, 400)
}

function handleEditorLoad() {
  isEditorLoading.value = false
  editorLoaded = true
  // 枚举引擎内置快捷键（供快捷键设置展示与键位映射）
  const editorEl = document.querySelector('.ne-editor') as any
  const svc = editorEl?.editor?.renderer?._$services?.IHotKeyRendererService
    || editorEl?.editor?.iRenderer?._$services?.IHotKeyRendererService
  if (svc) {
    const list = loadEngineShortcuts(svc)
    if (list.length) settings.setEngineShortcuts(list)
  }
  // 应用 slash 弹窗组件过滤（按设置隐藏用不到的组件）。
  // onLoad 触发时引擎实例尚未挂到 DOM，需延迟到实例就绪后设置。
  setTimeout(() => {
    applySlashFilter()
    applyTypography()
    applyEngineOptions()
  }, 500)
  // 编辑器就绪后绑定滚动跟踪（占位符随内容滚动）
  bindScrollTracking()
  tryInjectPending()

  // ── 图片双击预览 ──
  setTimeout(async () => {
    const container = document.querySelector('.editor-scroll-wrap')
    if (!container) return
    try {
      const Viewer = (await import('viewerjs')).default
      await import('viewerjs/dist/viewer.css' as string)
      let viewerInstance: any = null
      container.addEventListener('dblclick', (e: Event) => {
        const target = e.target as HTMLElement
        const img = target.closest('img, .ne-image img')
        if (!img || !container.contains(img)) return
        e.preventDefault()
        e.stopPropagation()
        // 使用离屏 clone 而非原始 img，防止 viewerjs 绑定 click 到原图
        viewerInstance?.destroy()
        const clone = document.createElement('img')
        clone.src = (img as HTMLImageElement).src
        clone.style.cssText = 'display:none;position:fixed;left:-9999px;top:-9999px'
        document.body.appendChild(clone)
        viewerInstance = new Viewer(clone, {
          backdrop: true,
          movable: true,
          scalable: true,
          toolbar: true,
          title: false,
          navbar: false,
          viewed() {
            (this as any).viewer.zoomTo(1)
          },
          hidden() {
            viewerInstance?.destroy()
            viewerInstance = null
            if (clone.parentNode) clone.parentNode.removeChild(clone)
          }
        })
        viewerInstance.show()
      }, { capture: true })
    } catch (e) {
      console.warn('[Image] viewerjs 加载失败:', e)
    }
  }, 500)
}

async function handleTitleChange() {
  if (store.currentDoc && docTitle.value !== store.currentDoc.title) {
    await store.saveDocument(store.currentDoc.id, { title: docTitle.value })
  }
}

function handleEditorError(error: Error) {
  console.error('[YuqueEditor] Error:', error)
}

/**
 * 图片上传回调 - 压缩图片后以 base64 内嵌
 * 策略：最大宽度 1920px，JPEG 质量 0.8，PNG 保持原格式
 */
async function handleUploadImage(params: {
  type: 'url' | 'file' | 'base64'
  data: string | File
}): Promise<{ url: string; size: number; filename?: string }> {
  try {
    let sourceImage: HTMLImageElement
    let mimeType = 'image/png'
    let originalSize = 0

    if (params.type === 'url') {
      // URL 类型直接返回
      return { url: params.data as string, size: 0 }
    }

    // 获取图片数据
    let dataUrl: string
    if (params.type === 'file') {
      const file = params.data as File
      mimeType = file.type
      originalSize = file.size
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
    } else {
      // base64 类型
      dataUrl = params.data as string
      originalSize = Math.round((dataUrl.length - 22) * 3 / 4) // 估算原始大小

      // 提取 MIME 类型
      if (dataUrl.startsWith('data:image/')) {
        const end = dataUrl.indexOf(';')
        if (end > 0) {
          mimeType = dataUrl.substring(5, end)
        }
      }
    }

    // 如果图片小于 500KB，直接返回不压缩
    if (originalSize < 500 * 1024) {
      return { url: dataUrl, size: originalSize }
    }

    // 加载图片到 Image 对象
    sourceImage = await loadImage(dataUrl)

    // 压缩参数
    const MAX_WIDTH = 1920
    const QUALITY = 0.8
    let targetWidth = sourceImage.naturalWidth
    let targetHeight = sourceImage.naturalHeight

    // 如果宽度超过最大值，按比例缩放
    if (targetWidth > MAX_WIDTH) {
      targetHeight = Math.round(targetHeight * (MAX_WIDTH / targetWidth))
      targetWidth = MAX_WIDTH
    }

    // 创建 Canvas 绘制压缩后的图片
    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')!

    // 对于带透明通道的图片（PNG），保持 PNG 格式
    // 对于其他格式，统一转为 JPEG 以获得更好的压缩率
    const outputFormat = mimeType === 'image/png' ? 'image/png' : 'image/jpeg'

    // 白色背景（JPEG 不支持透明）
    if (outputFormat === 'image/jpeg') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, targetWidth, targetHeight)
    }

    // 绘制图片
    ctx.drawImage(sourceImage, 0, 0, targetWidth, targetHeight)

    // 输出压缩后的 data URL
    const compressedUrl = canvas.toDataURL(outputFormat, outputFormat === 'image/jpeg' ? QUALITY : undefined)
    const compressedSize = Math.round((compressedUrl.length - 22) * 3 / 4)

    console.log(`[Image] 压缩: ${formatSize(originalSize)} → ${formatSize(compressedSize)} (${Math.round((1 - compressedSize / originalSize) * 100)}%)`)

    return { url: compressedUrl, size: compressedSize }
  } catch (e) {
    console.error('[UploadImage] 压缩失败，使用原图:', e)
    // 压缩失败时降级返回原图
    if (params.type === 'url') {
      return { url: params.data as string, size: 0 }
    }
    return { url: params.data as string, size: 0 }
  }
}

/** 加载图片到 HTMLImageElement */
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** 格式化文件大小 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`
  return `${(bytes / 1024 / 1024).toFixed(2)}MB`
}

function showContextMenu(e: MouseEvent, node: any, type: 'category' | 'doc') {
  e.stopPropagation()
  e.preventDefault()
  contextMenu.value = { visible: true, x: e.clientX, y: e.clientY, node, type }
  const closeMenu = () => {
    contextMenu.value.visible = false
    document.removeEventListener('click', closeMenu)
    document.removeEventListener('contextmenu', closeMenu)
  }
  document.addEventListener('click', closeMenu)
  document.addEventListener('contextmenu', closeMenu)
}

async function handleMenuAction(action: string) {
  const node = contextMenu.value.node
  const type = contextMenu.value.type
  contextMenu.value.visible = false
  if (!node) return

  try {
    if (action === 'newSibling') {
      // 新增同级目录
      const name = prompt('请输入分类名称')
      if (name) {
        await store.addCategory(name, node.parentId || null)
      }
    } else if (action === 'newSub') {
      // 新增子级目录
      const name = prompt('请输入分类名称')
      if (name) {
        await store.addCategory(name, node.id)
        expandedKeys.value.add(node.id)
      }
    } else if (action === 'newDoc') {
      // 在当前分类下新增文档
      await createDocument(node.id)
      expandedKeys.value.add(node.id)
    } else if (action === 'rename') {
      const newName = prompt('请输入新名称', node.name)
      if (newName) {
        await store.renameCategory(node.id, newName)
      }
    } else if (action === 'renameDoc') {
      const newName = prompt('请输入新名称', node.title)
      if (newName) {
        await store.saveDocument(node.id, { title: newName })
      }
    } else if (action === 'moveDoc') {
      // 打开移动弹窗，选择目标分类
      moveTargetDoc.value = node
      moveTargetCatId.value = ''
      showMoveDocModal.value = true
    } else if (action === 'delete') {
      if (confirm(`确定删除分类 "${node.name}" 吗？\n该分类下的所有子分类和文档也将被删除。`)) {
        await store.deleteCategory(node.id)
      }
    } else if (action === 'deleteDoc') {
      if (confirm(`确定删除文档 "${node.title}" 吗？`)) {
        await store.deleteDocument(node.id)
      }
    }
  } catch (e) {
    console.error('菜单操作失败:', e)
    alert('操作失败: ' + (e instanceof Error ? e.message : String(e)))
  }
}

async function createCategory() {
  const name = newCatName.value.trim()
  if (!name) return
  showNewCatModal.value = false
  newCatName.value = ''
  await nextTick()
  try {
    await store.addCategory(name, null)
  } catch (e) {
    console.error('创建分类失败:', e)
    alert('创建分类失败: ' + (e instanceof Error ? e.message : String(e)))
  }
}

async function createDocument(categoryId?: string) {
  const targetId = categoryId || store.selectedCategoryId
  if (targetId) {
    // 先保存当前文档的未落盘修改
    flushPendingSave()
    // 清理旧注入定时器（新建文档前防止旧内容注入新文档）
    clearInjectTimer()
    isSwitching.value = true
    // 清空编辑器状态，防止新文档组件用旧内容初始化（"新建复制一份"的根因）
    editorContent.value = ''
    pendingContent.value = ''
    docTitle.value = ''
    await store.addDocument(targetId, '无标题')
    isEditorLoading.value = true
  }
}

// 防抖保存：捕获触发时文档快照，切换 tab 前由 flushPendingSave 主动落盘
watch(editorContent, () => {
  if (!store.currentDoc) return
  // 切换中：editorContent 被主动清空，禁止记录空快照（防覆盖保存）
  if (isSwitching.value) return
  // 切换/注入未完成时（pendingContent 尚存）不记录空内容快照，
  // 防止"切换瞬间清空 editorContent"把新文档覆盖为空（防抖保存竞态）
  if (pendingContent.value !== null && !editorContent.value) return
  pendingSave = {
    docId: store.currentDoc.id,
    content: editorContent.value,
    title: docTitle.value
  }
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(flushPendingSave, 2000)
})

watch(() => store.currentDoc, (doc) => {
  // 仅同步标题；内容由 selectDocument → pendingContent → handleEditorLoad 注入
  if (doc) {
    docTitle.value = doc.title
  }
})

// 排版风格设置变化时即时应用
watch(
  () => [settings.getValue('knowledge', 'typography'), settings.getValue('knowledge', 'paragraphSpacing')],
  () => applyTypography()
)

onMounted(async () => {
  // 加载设置（slash 组件/工具栏显隐），完成后编辑器 onLoad 会自动应用
  await settings.load()
  applyToolbarHide()
  document.addEventListener('keydown', handleSlashInList)

  // 注册快捷键动作：编辑器操作 + 字体/高亮颜色
  registerAction('editorSelectAll', selectAllInEditor)
  registerAction('editorScrollEnd', scrollToEditorEnd)
  const colorActions: [string, (r: any) => void][] = [
    ['colorDefault', r => r.clearColor()],
    ['colorRed', r => r.setColor('#E54D42')],
    ['colorYellow', r => r.setColor('#F6B00B')],
    ['colorGreen', r => r.setColor('#5FB236')],
    ['colorBlue', r => r.setColor('#1890FF')],
    ['colorPurple', r => r.setColor('#722ED1')],
    ['highlightYellow', r => r.setBgColor('#FFFBE6')],
    ['highlightRed', r => r.setBgColor('#FFF1F0')],
    ['highlightGreen', r => r.setBgColor('#F6FFED')],
    ['highlightBlue', r => r.setBgColor('#E6F7FF')],
    ['highlightPink', r => r.setBgColor('#FFF0F6')],
  ]
  for (const [id, fn] of colorActions) {
    registerAction(id, () => {
      if (editorRef.value) fn(editorRef.value)
    })
  }

  await Promise.all([
    store.loadCategories(),
    store.loadDocuments()
  ])

  // 默认展开所有根分类
  for (const cat of store.treeData) {
    expandedKeys.value.add(cat.id)
  }

  // tab 溢出计算：监听 tabs-bar 宽度变化
  nextTick(() => {
    updateVisibleTabs()
    const bar = tabsBarRef.value
    if (bar && typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => updateVisibleTabs())
      ro.observe(bar)
    }
  })
})

// 组件卸载时清理键盘监听（防止跨组件泄漏）
onUnmounted(() => {
  unbindScrollTracking()
  document.removeEventListener('keydown', handleSlashInList)
  ;[
    'editorSelectAll', 'editorScrollEnd',
    'colorDefault', 'colorRed', 'colorYellow', 'colorGreen', 'colorBlue', 'colorPurple',
    'highlightYellow', 'highlightRed', 'highlightGreen', 'highlightBlue', 'highlightPink',
  ].forEach(unregisterAction)
})
</script>

<template>
  <div class="kb-root">
    <!-- 左侧边栏 -->
    <aside class="kb-sidebar">
      <div class="sidebar-header">
        <div class="sidebar-title">
          <span>📂</span>
          <span>知识</span>
        </div>
        <a-tooltip title="新建文档">
          <button
            class="icon-btn"
            :disabled="!store.selectedCategoryId"
            @click="() => createDocument()"
          >
            <FileAddOutlined />
          </button>
        </a-tooltip>
      </div>

      <div class="search-box">
        <SearchOutlined class="search-icon" />
        <input
          v-model="searchKeyword"
          class="search-input"
          placeholder="搜索文档..."
        />
        <button v-if="searchKeyword" class="search-clear" @click="searchKeyword = ''">×</button>
      </div>

      <div class="tree-container">
        <template v-if="isSearching">
          <div class="search-results">
            <p class="search-count">{{ filteredDocs.length }} 个结果</p>
            <div
              v-for="doc in filteredDocs"
              :key="doc.id"
              class="search-item"
              :class="{ active: store.currentDoc?.id === doc.id }"
              @click="selectDocument(doc)"
            >
              <FileOutlined class="search-item-icon" />
              <div class="search-item-info">
                <p class="search-item-title">{{ doc.title }}</p>
              </div>
            </div>
            <div v-if="filteredDocs.length === 0" class="search-empty">
              无匹配文档
            </div>
          </div>
        </template>

        <template v-else>
          <!-- Level 1: 根分类 -->
          <template v-for="root in store.treeData" :key="root.id">
            <div
              class="tree-item cat-item"
              :class="{ active: store.selectedCategoryId === root.id }"
              @click="handleCategoryClick(root)"
              @contextmenu="showContextMenu($event, root, 'category')"
            >
              <span
                v-if="hasContent(root)"
                class="expand-toggle"
                :class="{ collapsed: !isExpanded(root.id) }"
              >▸</span>
              <span v-else class="expand-toggle leaf"></span>
              <FolderOutlined class="tree-icon" />
              <span class="tree-label">{{ root.name }}</span>
              <span class="tree-count" v-if="root.docs.length > 0">{{ root.docs.length }}</span>
            </div>

            <!-- Level 1 展开内容：子分类 + 文档 -->
            <template v-if="isExpanded(root.id)">
              <!-- Level 2: 子分类 -->
              <template v-for="child in root.children" :key="child.id">
                <div
                  class="tree-item cat-item level-2"
                  :class="{ active: store.selectedCategoryId === child.id }"
                  @click="handleCategoryClick(child)"
                  @contextmenu="showContextMenu($event, child, 'category')"
                >
                  <span
                    v-if="hasContent(child)"
                    class="expand-toggle"
                    :class="{ collapsed: !isExpanded(child.id) }"
                  >▸</span>
                  <span v-else class="expand-toggle leaf"></span>
                  <FolderOutlined class="tree-icon" />
                  <span class="tree-label">{{ child.name }}</span>
                  <span class="tree-count" v-if="child.docs.length > 0">{{ child.docs.length }}</span>
                </div>

                <!-- Level 2 展开内容：子子分类 + 文档 -->
                <template v-if="isExpanded(child.id)">
                  <!-- Level 3: 子子分类 -->
                  <template v-for="grandchild in child.children" :key="grandchild.id">
                    <div
                      class="tree-item cat-item level-3"
                      :class="{ active: store.selectedCategoryId === grandchild.id }"
                      @click="handleCategoryClick(grandchild)"
                      @contextmenu="showContextMenu($event, grandchild, 'category')"
                    >
                      <span
                        v-if="hasContent(grandchild)"
                        class="expand-toggle"
                        :class="{ collapsed: !isExpanded(grandchild.id) }"
                      >▸</span>
                      <span v-else class="expand-toggle leaf"></span>
                      <FolderOutlined class="tree-icon" />
                      <span class="tree-label">{{ grandchild.name }}</span>
                      <span class="tree-count" v-if="grandchild.docs.length > 0">{{ grandchild.docs.length }}</span>
                    </div>

                    <!-- Level 3 展开内容：文档 -->
                    <template v-if="isExpanded(grandchild.id)">
                      <div
                        v-for="doc in grandchild.docs"
                        :key="doc.id"
                        class="tree-item doc-item level-4"
                        :class="{ active: store.currentDoc?.id === doc.id }"
                        @click="selectDocument(doc)"
                        @contextmenu="showContextMenu($event, doc, 'doc')"
                      >
                        <span class="expand-toggle leaf"></span>
                        <FileOutlined class="tree-icon" />
                        <span class="tree-label">{{ doc.title }}</span>
                      </div>
                    </template>
                  </template>

                  <!-- Level 2 的文档 -->
                  <div
                    v-for="doc in child.docs"
                    :key="doc.id"
                    class="tree-item doc-item level-3"
                    :class="{ active: store.currentDoc?.id === doc.id }"
                    @click="selectDocument(doc)"
                    @contextmenu="showContextMenu($event, doc, 'doc')"
                  >
                    <span class="expand-toggle leaf"></span>
                    <FileOutlined class="tree-icon" />
                    <span class="tree-label">{{ doc.title }}</span>
                  </div>
                </template>
              </template>

              <!-- Level 1 的文档 -->
              <div
                v-for="doc in root.docs"
                :key="doc.id"
                class="tree-item doc-item level-2"
                :class="{ active: store.currentDoc?.id === doc.id }"
                @click="selectDocument(doc)"
                @contextmenu="showContextMenu($event, doc, 'doc')"
              >
                <span class="expand-toggle leaf"></span>
                <FileOutlined class="tree-icon" />
                <span class="tree-label">{{ doc.title }}</span>
              </div>
            </template>
          </template>
        </template>
      </div>

      <div class="sidebar-footer">
        <button class="footer-btn" @click="showNewCatModal = true">
          新建分类
        </button>
        <button class="footer-btn" @click="store.loadCategories()">
          刷新
        </button>
      </div>
    </aside>

    <!-- 右侧工作区 -->
    <main class="kb-main">
      <!-- Tab 栏 -->
      <div class="tabs-bar" ref="tabsBarRef">
        <template v-if="store.openTabs.length > 0">
          <div
            v-for="tab in store.openTabs"
            :key="tab.docId"
            class="tab"
            :class="{ active: store.activeTabId === tab.docId, hidden: overflowTabIds.includes(tab.docId) }"
            @click="switchTabWithFlush(tab.docId)"
          >
            <FileOutlined class="tab-icon" />
            <span class="tab-title">{{ tab.title }}</span>
            <span v-if="tab.modified" class="tab-dot"></span>
            <button class="tab-close" @click.stop="closeTabWithFlush(tab.docId)">×</button>
          </div>
          <!-- 溢出标签收纳下拉 -->
          <a-dropdown v-if="hiddenTabs.length > 0" :trigger="['click']">
            <button class="tabs-more-btn">▾ {{ hiddenTabs.length }}</button>
            <template #overlay>
              <a-menu @click="handleOverflowTabClick">
                <a-menu-item v-for="tab in hiddenTabs" :key="tab.docId">{{ tab.title }}</a-menu-item>
              </a-menu>
            </template>
          </a-dropdown>
        </template>
        <div v-else class="tabs-empty">暂无打开的文档</div>
      </div>

      <!-- 编辑区域 -->
      <div class="editor-layout" v-if="store.currentDoc">
        <!-- 文档主标题输入区 -->
        <div class="doc-header" v-if="store.activeTabId">
          <input
            v-model="docTitle"
            class="doc-title"
            placeholder="无标题"
            @change="handleTitleChange"
          />
        </div>

        <div class="editor-body-row">
          <div class="editor-scroll-wrap">
            <YuqueRichText
              v-if="store.activeTabId"
              :key="store.activeTabId"
              ref="editorRef"
              :value="editorContent"
              :show-toolbar="true"
              :show-toc="false"
              :paragraph-spacing="true"
              :dark-mode="editorDarkMode"
              :default-font-size="editorFontSize"
              :upload-image="handleUploadImage"
              scheme="text/html"
              @change="handleEditorChange"
              @selectionchange="updateEmptyPlaceholder"
              @load="handleEditorLoad"
              @error="handleEditorError"
            />
            <!-- 空段落占位符：仅光标位于空段落时显示，纯视觉引导不拦截输入 -->
            <span
              v-if="showEmptyPlaceholder && !isEditorLoading"
              class="editor-empty-placeholder"
              :style="placeholderLeft !== null && placeholderTop !== null
                ? { left: placeholderLeft + 'px', top: placeholderTop + 'px' }
                : {}"
            >输入 / 唤起更多</span>
          </div>

          <!-- 选中文字浮动格式工具栏（独立组件，fixed 定位不侵入引擎 DOM） -->
          <FloatToolbar
            v-if="store.activeTabId && floatToolbarEnabled"
            :editor-ref="editorRef"
            :dark="editorDarkMode"
          />

          <div v-if="isEditorLoading" class="editor-loading">
            <div class="loading-spinner"></div>
            <span>编辑器加载中...</span>
          </div>

          <!-- 右侧大纲面板 -->
          <aside class="outline-panel">
            <div class="outline-header">大纲</div>
            <div class="outline-content" ref="outlineRef">
            <div v-if="outlineItems.length > 0" class="outline-list">
              <div
                v-for="(item, idx) in outlineItems"
                :key="idx"
                class="outline-item"
                :class="`level-${item.level}`"
                @click="scrollToHeading(item)"
              >
                {{ item.text }}
              </div>
            </div>
            <div v-else class="outline-empty">暂无大纲</div>
          </div>
        </aside>
      </div>
      </div>

      <!-- 空状态 -->
      <div v-else-if="store.selectedCategory" class="empty-state">
        <h2 class="empty-title">{{ store.selectedCategory!.name }}</h2>
        <p class="empty-desc">该分类下暂无文档</p>
        <a-button type="primary" @click="createDocument">
          <template #icon><FileAddOutlined /></template>新建文档
        </a-button>
      </div>

      <div v-else class="empty-state">
        <div class="empty-icon">📄</div>
        <p class="empty-text">选择左侧文档开始编辑</p>
      </div>
    </main>

    <!-- 右键菜单 -->
    <Teleport to="body">
      <div
        v-if="contextMenu.visible"
        class="context-menu"
        :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
      >
        <!-- 分类右键菜单 -->
        <template v-if="contextMenu.type === 'category'">
          <div class="menu-item" @click="handleMenuAction('newSibling')">
            <FolderAddOutlined /> 新增同级目录
          </div>
          <div class="menu-item" @click="handleMenuAction('newSub')">
            <FolderOutlined /> 新增子级目录
          </div>
          <div class="menu-item" @click="handleMenuAction('newDoc')">
            <FileAddOutlined /> 新增文档
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item" @click="handleMenuAction('rename')">
            <EditOutlined /> 重命名
          </div>
          <div class="menu-item danger" @click="handleMenuAction('delete')">
            <DeleteOutlined /> 删除
          </div>
        </template>
        <!-- 文档右键菜单 -->
        <template v-else>
          <div class="menu-item" @click="handleMenuAction('renameDoc')">
            <EditOutlined /> 重命名
          </div>
          <div class="menu-item" @click="handleMenuAction('moveDoc')">
            <FolderOutlined /> 移动到...
          </div>
          <div class="menu-divider"></div>
          <div class="menu-item danger" @click="handleMenuAction('deleteDoc')">
            <DeleteOutlined /> 删除
          </div>
        </template>
      </div>
    </Teleport>

    <!-- 新建分类弹窗 -->
    <a-modal
      v-model:open="showNewCatModal"
      title="新建分类"
      width="360px"
      :footer="null"
      :destroyOnClose="true"
    >
      <a-input
        v-model:value="newCatName"
        placeholder="分类名称"
        @pressEnter="createCategory"
        autofocus
        class="mb-4"
      />
      <div class="flex justify-end gap-2">
        <a-button @click="showNewCatModal = false">取消</a-button>
        <a-button type="primary" @click="createCategory">创建</a-button>
      </div>
    </a-modal>

    <!-- 移动文档弹窗 -->
    <a-modal
      v-model:open="showMoveDocModal"
      title="移动文档到"
      width="360px"
      :ok-button-props="{ disabled: !moveTargetCatId }"
      ok-text="移动"
      cancel-text="取消"
      @ok="confirmMoveDoc"
      :destroyOnClose="true"
    >
      <p class="mb-2 text-sm text-gray-500">
        选择目标分类：<strong>{{ moveTargetDoc?.title || '' }}</strong>
      </p>
      <a-tree
        v-if="moveTreeData.length > 0"
        :tree-data="moveTreeData"
        :default-expand-all="true"
        :selected-keys="moveTargetCatId ? [moveTargetCatId] : []"
        @select="(keys: any[]) => { moveTargetCatId = keys[0] as string }"
      />
    </a-modal>
  </div>
</template>

<style scoped>
.kb-root {
  display: flex;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
  background: #ffffff;
}

/* 左侧边栏（背景与编辑区一致） */
.kb-sidebar {
  width: 260px;
  flex-shrink: 0;
  min-width: 0;
  background: #fff;
  border-right: 1px solid #e1e4e8;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-header {
  padding: 10px 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.sidebar-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
  color: #2c3e50;
}

.icon-btn {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  border-radius: 4px;
  cursor: pointer;
  color: #666;
  transition: all 0.15s;
}

.icon-btn:hover:not(:disabled) {
  background: #f0f2f5;
  color: #007aff;
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.search-box {
  margin: 0 8px 8px;
  background: #fff;
  border: 1px solid #e1e4e8;
  border-radius: 4px;
  padding: 4px 8px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.search-icon {
  color: #666;
  font-size: 12px;
}

.search-input {
  flex: 1;
  border: none;
  outline: none;
  font-size: 13px;
  background: transparent;
  color: #2c3e50;
}

.search-input::placeholder {
  color: #999;
}

.search-clear {
  border: none;
  background: transparent;
  color: #999;
  cursor: pointer;
  font-size: 16px;
  padding: 0;
  line-height: 1;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  padding: 2px 0;
  user-select: none;
}

.tree-item {
  padding: 3px 8px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 4px;
  color: #3a3f45;
  transition: background 0.12s;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 12.5px;
  line-height: 1.5;
  border-radius: 3px;
  margin: 0 4px;
}

.tree-item:hover {
  background: #eef0f3;
}

.tree-item.active {
  background: #e6f7ff;
  color: #007aff;
}

/* 分类节点 */
.cat-item {
  font-weight: 500;
}

/* 文档节点 */
.doc-item {
  color: #5a6068;
  font-weight: 400;
}

.doc-item .tree-icon {
  color: #8a9099;
}

/* 层级缩进 - 精确控制每层缩进 */
.level-1 {
  padding-left: 12px;
}

.level-2 {
  padding-left: 24px;
}

.level-3 {
  padding-left: 36px;
}

.level-4 {
  padding-left: 48px;
}

.expand-toggle {
  width: 12px;
  height: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 8px;
  color: #999;
  transition: transform 0.15s;
  flex-shrink: 0;
}

.expand-toggle.collapsed {
  transform: rotate(-90deg);
}

.expand-toggle.leaf {
  visibility: hidden;
}

.tree-icon {
  font-size: 12px;
  flex-shrink: 0;
  color: #6a7078;
}

.cat-item .tree-icon {
  color: #5a8ec4;
}

.tree-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 文档数量标记 */
.tree-count {
  font-size: 10px;
  color: #999;
  background: #e8eaed;
  border-radius: 8px;
  padding: 0 5px;
  line-height: 16px;
  flex-shrink: 0;
  min-width: 16px;
  text-align: center;
}

.tree-item.active .tree-count {
  background: #b3d9ff;
  color: #007aff;
}

/* 搜索结果 */
.search-results {
  padding: 0 8px;
}

.search-count {
  font-size: 11px;
  color: #999;
  margin-bottom: 4px;
  padding: 0 4px;
}

.search-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 3px;
  cursor: pointer;
  margin-bottom: 1px;
  transition: background 0.12s;
}

.search-item:hover {
  background: #eef0f3;
}

.search-item.active {
  background: #e6f7ff;
}

.search-item-icon {
  font-size: 12px;
  color: #8a9099;
}

.search-item-info {
  flex: 1;
  min-width: 0;
}

.search-item-title {
  font-size: 12.5px;
  color: #3a3f45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-empty {
  padding: 16px 12px;
  text-align: center;
  color: #999;
  font-size: 12px;
}

/* 侧边栏底部 */
.sidebar-footer {
  padding: 8px;
  border-top: 1px solid #e1e4e8;
  display: flex;
  gap: 6px;
}

.footer-btn {
  flex: 1;
  text-align: center;
  padding: 4px;
  border: 1px solid #e1e4e8;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
  font-size: 11px;
  color: #5a6068;
  transition: all 0.15s;
}

.footer-btn:hover {
  border-color: #007aff;
  color: #007aff;
}

/* 右侧工作区 */
.kb-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  width: 0;
  overflow: hidden;
}

/* Tab 栏 */
.tabs-bar {
  height: 38px;
  border-bottom: 1px solid #e1e4e8;
  display: flex;
  align-items: center;
  padding: 0 10px;
  background: #fcfcfc;
  overflow: hidden;
  flex-shrink: 0;
  min-width: 0;
  width: 100%;
}

.tabs-empty {
  color: #999;
  font-size: 13px;
  padding: 0 16px;
}

.tab {
  padding: 0 14px;
  height: 30px;
  display: flex;
  align-items: center;
  gap: 6px;
  border-radius: 6px;
  cursor: pointer;
  color: #666;
  font-size: 13px;
  border: 1px solid transparent;
  white-space: nowrap;
  transition: all 0.2s;
  flex-shrink: 0;
  min-width: 120px;
  max-width: 200px;
}

/* 溢出收纳的标签隐藏（由 updateVisibleTabs 计算） */
.tab.hidden {
  display: none;
}

/* 标题超长省略 + hover 显示全名 */
.tab-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex: 1;
}

/* 溢出下拉按钮 */
.tabs-more-btn {
  margin-left: auto;
  height: 26px;
  padding: 0 10px;
  border: 1px solid #e1e4e8;
  border-radius: 6px;
  background: #fff;
  color: #666;
  font-size: 12px;
  cursor: pointer;
  flex-shrink: 0;
}
.tabs-more-btn:hover {
  color: #165dff;
  border-color: #165dff;
}

.tab:hover {
  background: #f0f0f0;
}

.tab.active {
  background: #fff;
  color: #2c3e50;
  border-color: #e1e4e8;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.05);
  font-weight: 500;
}

.tab-icon {
  font-size: 12px;
}

.tab-title {
  max-width: 150px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #007aff;
}

.tab-close {
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  border-radius: 3px;
  color: inherit;
  cursor: pointer;
  font-size: 14px;
  line-height: 1;
  transition: all 0.15s;
}

.tab-close:hover {
  background: rgba(0, 0, 0, 0.1);
}

/* 编辑区域 - 基础容器 */
.editor-layout {
  flex: 1;
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: #fff;
  display: flex;
  flex-direction: column;
}

/* 编辑器 + 大纲 flex 行容器 */
.editor-body-row {
  flex: 1;
  display: flex;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  position: relative;
}

/* 编辑器滚动容器 - 外层不滚动，滚动交给引擎监听的 .ne-editor-wrap（引擎 scroller 自动检测到它） */
.editor-scroll-wrap {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow: hidden;
  position: relative; /* 占位提示 absolute 锚点 */
}

/* 高度链：让 .ne-editor-wrap 获得约束高度并成为真实滚动容器
   （引擎 scroller=.ne-editor-wrap，监听其滚动 → 视口更新 → 滚动后节点挂载） */
.editor-layout :deep(.editor-scroll-wrap > div) {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.editor-layout :deep(.editor-scroll-wrap > div > div) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.editor-layout :deep(.ne-editor) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.editor-layout :deep(.ne-editor-box) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}
.editor-layout :deep(.ne-editor-wrap) {
  flex: 1;
  min-height: 0;
  overflow-y: auto !important;
  /* 右侧让位 220px 给大纲面板（absolute 覆盖），滚动条不被大纲遮挡 */
  margin-right: 220px !important;
}

/* slash 快捷插入面板：收敛高度（原引擎默认 600px 过高，与主流编辑器 400px 级对齐） */
.editor-layout :deep(.ne-ui-slash-card-select-menu),
.editor-layout :deep(.ne-ui-boundary-popover) {
  height: 420px !important;
  max-height: 420px !important;
}

/* 光标更醒目：亮蓝（块状 caret-shape 已按用户要求恢复默认细光标） */
.editor-layout :deep(.ne-engine) {
  caret-color: #165dff !important;
}

/* 隐藏"返回文档"按钮 */
.editor-layout :deep(.ne-editor-header) {
  display: none !important;
}

/* 工具栏吸顶（npm 包原生 .ne-ui 为 relative 不吸顶，语雀官方吸顶为产品层 CSS） */
.editor-layout :deep(.ne-ui) {
  position: sticky !important;
  top: 0 !important;
  z-index: 100 !important;
  background: #fff !important;
  height: 42px !important;
  min-height: 42px !important;
  border-bottom: 1px solid #e1e4e8 !important;
}

/* 工具栏内部容器同步压缩（按钮 26-32px，原 50px 为容器 padding 撑起） */
.editor-layout :deep(.ne-ui-toolbar) {
  height: 42px !important;
  min-height: 42px !important;
  padding-top: 4px !important;
  padding-bottom: 4px !important;
}

/* 右侧大纲面板 - absolute 定位（方案B）：不占 flex 位 → 编辑区自动全宽，
   工具栏随之与标题区/Tab栏同宽；top=42px 工具栏高度，头部与内容滚动区顶部对齐 */
.outline-panel {
  position: absolute;
  right: 0;
  top: 42px;
  bottom: 0;
  width: 220px;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-left: 1px solid #eef0f2;
}

.outline-header {
  height: 42px;
  display: flex;
  align-items: center;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 600;
  color: #1f2329;
  border-bottom: 1px solid #eef0f2;
  flex-shrink: 0;
}

.outline-content {
  flex: 1;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  padding: 8px 0;
}

.outline-list {
  display: flex;
  flex-direction: column;
}

.outline-item {
  padding: 2px 12px 2px 20px;
  font-size: 12px;
  color: #4e5969;
  cursor: pointer;
  transition: background 0.12s;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border-left: 2px solid transparent;
  position: relative;
  line-height: 1.4;
}

.outline-item::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
  background: transparent;
  transition: background 0.12s;
}

.outline-item:hover {
  background: #f2f3f5;
  color: #165dff;
}

.outline-item:hover::before {
  background: #165dff;
}

.outline-item.level-1 { font-size: 13px; font-weight: 600; }
.outline-item.level-2 { padding-left: 32px; }
.outline-item.level-2::before { left: 12px; }
.outline-item.level-3 { padding-left: 44px; font-size: 11px; color: #86909c; }
.outline-item.level-3::before { left: 24px; }
.outline-item.level-4,
.outline-item.level-5,
.outline-item.level-6 { padding-left: 56px; font-size: 11px; color: #86909c; }
.outline-item.level-4::before,
.outline-item.level-5::before,
.outline-item.level-6::before { left: 36px; }

.outline-empty {
  padding: 16px;
  font-size: 12px;
  color: #c9cdd4;
  text-align: center;
}

.doc-header {
  padding: 16px 40px 0;
  flex-shrink: 0;
  min-width: 0;
  width: 100%;
  border-bottom: 1px solid #eef0f2;
}

.doc-title {
  width: 100%;
  max-width: none;
  font-size: 32px;   /* 方案B：26→32，形成 文档标题32 > H1 28 > H2 24 层级 */
  font-weight: 700;
  border: none;
  outline: none;
  background: transparent;
  color: #1f2329;
  padding: 0 0 10px;
  line-height: 1.3;
  margin-bottom: 0;
  font-family: inherit;
}

.doc-title::placeholder {
  color: #c2c6cc;
  font-weight: 600;
}

.editor-wrapper.is-loading .editor-loading {
  display: flex;
}

/* ── 以下为回滚后的状态：移除所有针对 yuque 编辑器内部 DOM 的覆盖 ──
 * 2026-07 布局重构：导航 50px + 知识树 260px + 宿主 1130px，内容区恢复
 * 组件官方标准 750px。此前为修表格/代码块溢出而加的容器守卫、滚动层
 * 调整、宽度约束等覆盖全部移除，回归组件原生渲染（验证布局宽度是否
 * 为历史 bug 的根因）。 */

/* ── 布局适配覆盖（2026-07 重构后确认必需，非 bug 补丁）──
 * 内容区自适应宿主宽度：宿主 910 = 视口 1440 - 导航 50 - 知识树 260 - 大纲 220。
 * 原 margin-right: 280px 为内置 toc 让位，toc 已禁用（show-toc=false）故移除；
 * 内容区实际宽度 830px = engine 910 - padding 40*2。 */
.editor-layout :deep(.ne-engine) > * {
  max-width: 830px !important;
  margin-left: auto !important;
  margin-right: auto !important;
}

.editor-loading {
  position: absolute;
  inset: 0;
  display: none;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  background: #fff;
  z-index: 10;
  color: #666;
  font-size: 13px;
}

.loading-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid #f0f0f0;
  border-top-color: #007aff;
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* 空状态 */
.empty-state {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px;
}

.empty-title {
  font-size: 28px;
  font-weight: 700;
  color: #2c3e50;
  margin-bottom: 8px;
}

.empty-desc {
  font-size: 14px;
  color: #666;
  margin-bottom: 24px;
}

.empty-icon {
  font-size: 64px;
  margin-bottom: 16px;
}

.empty-text {
  font-size: 14px;
  color: #666;
}

/* 右键菜单 */
.context-menu {
  position: fixed;
  background: #fff;
  border: 1px solid #d9dce1;
  border-radius: 6px;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.12);
  padding: 4px;
  min-width: 150px;
  z-index: 10000;
  user-select: none;
}

.menu-item {
  padding: 5px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: #3a3f45;
  transition: background 0.12s;
  border-radius: 4px;
}

.menu-item:hover {
  background: #eef0f3;
}

.menu-item.danger {
  color: #e74c3c;
}

.menu-item.danger:hover {
  background: #fdecea;
}

.menu-divider {
  height: 1px;
  background: #e8eaed;
  margin: 3px 6px;
}

/* 工具类 */
.mb-4 {
  margin-bottom: 16px;
}

.flex {
  display: flex;
}

.justify-end {
  justify-content: flex-end;
}

.gap-2 {
  gap: 8px;
}

/* 滚动条 */
.tree-container::-webkit-scrollbar {
  width: 6px;
}

.tree-container::-webkit-scrollbar-thumb {
  background: #dcdcdc;
  border-radius: 3px;
}

.tree-container::-webkit-scrollbar-thumb:hover {
  background: #c0c0c0;
}

/* 空段落占位符（Placeholder）：仅视觉引导，不拦截输入、不可选中 */
.editor-empty-placeholder {
  position: absolute;
  display: block;
  line-height: 20px;
  color: #999;
  font-size: 15px;
  font-weight: 400;
  text-align: left;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  z-index: 5;
}
</style>
