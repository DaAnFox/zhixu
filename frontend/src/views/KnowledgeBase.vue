<script setup lang="ts">
import { ref, computed, watch, onMounted, nextTick, onErrorCaptured, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useKnowledgeStore } from '../stores/knowledge'
import { useNotesStore } from '../stores/notes'
import { useSettingsStore } from '../stores/settings'
import { toolbarOptions, FONT_SCHEMES } from '../config/settings-schema'
import { registerAction, unregisterAction, loadEngineShortcuts } from '../utils/shortcut-manager'
import { cleanPaste } from '../utils/paste-cleaner'
import { YuqueRichText } from 'yuque-editor-core/vue'
import type { YuqueEditorRef, UploadResult } from 'yuque-editor-core/editor'
import FloatToolbar from '../components/FloatToolbar.vue'
import {searchAll, type SearchResult} from '../api/knowledge'
import {GetDiary} from '../api/diaries'
import {
  FileAddOutlined,
  SearchOutlined,
  EditOutlined,
  DeleteOutlined,
  FolderOutlined,
  FolderAddOutlined,
  FileOutlined,
  FileWordOutlined,
} from '@ant-design/icons-vue'
import * as systemApi from '../api/system'

const store = useKnowledgeStore()
const settings = useSettingsStore()
const router = useRouter()

// ── 全文搜索 ──
const searchText = ref('')
const searchResults = ref<SearchResult[]>([])

async function onSearch() {
  const q = searchText.value.trim()
  if (q.length < 2) {
    searchResults.value = []
    return
  }
  searchResults.value = await searchAll(q)
}

async function openSearchResult(r: SearchResult) {
  searchResults.value = []
  if (r.docType === 'knowledge') {
    const doc = await store.loadDocContent(r.docId)
    if (doc) await store.selectDocument(doc)
  } else {
    const d = await GetDiary(r.docId)
    if (!d) return
    const notes = useNotesStore()
    await notes.selectNotebook(d.notebookId)
    await notes.ensureDiaryForDate(d.date)
    router.push({name: 'notes'})
  }
}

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

/** 四档字号方案：正文与标题联动 */
const fontScheme = computed(() => {
  const s = settings.getValue('knowledge', 'fontSizeScheme')
  return FONT_SCHEMES[s] || FONT_SCHEMES.standard
})
const editorFontSize = computed(() => fontScheme.value.body)

/** 标题字号样式注入（覆盖引擎默认 28/24/20） */
const headingStyle = computed(() => {
  const m = fontScheme.value
  return `
    .ne-editor ne-h1 { font-size: ${m.h1}px !important; line-height: ${m.h1 + 8}px !important; }
    .ne-editor ne-h2 { font-size: ${m.h2}px !important; line-height: ${m.h2 + 8}px !important; }
    .ne-editor ne-h3 { font-size: ${m.h3}px !important; line-height: ${m.h3 + 8}px !important; }
  `
})
let headingStyleEl: HTMLStyleElement | null = null
function applyHeadingStyle() {
  document.querySelectorAll('[data-heading-style]').forEach(el => el.remove())
  headingStyleEl = null
  if (!headingStyle.value) return
  headingStyleEl = document.createElement('style')
  headingStyleEl.dataset.headingStyle = '1'
  document.head.appendChild(headingStyleEl)
  headingStyleEl.textContent = headingStyle.value
}
watch(headingStyle, applyHeadingStyle)

/** 选中文字浮动工具栏开关（默认开启） */
const floatToolbarEnabled = computed(() => settings.getValue('knowledge', 'floatToolbar') !== 'false')

/** 注入/更新隐藏工具栏按钮的样式（Vue 模板不允许 <style> 标签，用 JS 维护） */
let toolbarHideStyleEl: HTMLStyleElement | null = null
function applyToolbarHide() {
  const css = toolbarHideStyle.value
  // 清理所有模块的工具栏隐藏样式（路由切换时避免旧模块残留互相影响）
  document.querySelectorAll('[data-toolbar-hide]').forEach(el => el.remove())
  toolbarHideStyleEl = null
  if (!css) {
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
 * 光标位置记忆：按 docId 存储光标在编辑器纯文本中的字符偏移量。
 * 切换文档 / 组件卸载前保存，内容注入后恢复。
 */
const cursorOffsets = new Map<string, number>()

/** 保存当前光标位置到 cursorOffsets（按当前活动文档 ID 存储） */
function saveCursorOffset() {
  if (!store.activeTabId) return
  const engine = document.querySelector('.ne-engine')
  if (!engine) return
  const sel = window.getSelection()
  if (!sel || !sel.rangeCount) return
  const range = sel.getRangeAt(0)
  if (!engine.contains(range.startContainer)) return

  // 用 TreeWalker 累计光标前的文本字符数
  const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT)
  let offset = 0
  let node: Node | null
  while ((node = walker.nextNode())) {
    if (node === range.startContainer) {
      offset += range.startOffset
      break
    }
    offset += (node.textContent || '').length
  }
  cursorOffsets.set(store.activeTabId, offset)
}

/** 恢复光标位置（从 cursorOffsets 读取目标文档的偏移量） */
function restoreCursorOffset(docId: string) {
  const offset = cursorOffsets.get(docId)
  if (offset === undefined) return
  const engine = document.querySelector('.ne-engine')
  if (!engine) return

  // 用 TreeWalker 遍历到目标偏移所在的文本节点
  const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT)
  let accumulated = 0
  let node: Node | null
  while ((node = walker.nextNode())) {
    const textLen = (node.textContent || '').length
    if (accumulated + textLen >= offset) {
      // 目标偏移在此节点内
      const sel = window.getSelection()
      if (!sel) return
      const range = document.createRange()
      range.setStart(node, Math.min(offset - accumulated, textLen))
      range.collapse(true)
      sel.removeAllRanges()
      sel.addRange(range)
      // 滚动到光标位置
      const rect = range.getBoundingClientRect()
      if (rect.top || rect.left) {
        const container = document.querySelector('.editor-scroll-wrap')
        if (container) {
          const containerRect = container.getBoundingClientRect()
          if (rect.top < containerRect.top || rect.bottom > containerRect.bottom) {
            (range.startContainer.parentElement as HTMLElement)?.scrollIntoView({ block: 'center' })
          }
        }
      }
      return
    }
    accumulated += textLen
  }
  // 偏移超出范围（内容可能已变化），光标放末尾
  const lastChild = engine.lastElementChild
  if (lastChild) {
    const sel = window.getSelection()
    if (sel) {
      const range = document.createRange()
      range.selectNodeContents(lastChild)
      range.collapse(false)
      sel.removeAllRanges()
      sel.addRange(range)
    }
  }
}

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

/**
 * slash 快捷插入弹窗定位修正。
 * 背景：编辑器滚动发生在 .ne-editor-wrap 内部，但引擎按 document.body 的滚动量
 * 计算弹窗位置（引擎 scrollNode 默认为 body），导致弹窗出现在偏离 / 符号的上方。
 * 修复：弹窗出现时，以 / 字符的视口位置为基准重算 popover 的 top；
 * 弹窗所在 overlay 随滚动容器同步滚动，因此只需在打开时修正一次。
 */
let slashPosObserver: MutationObserver | null = null

function fixSlashPopupPosition() {
  const pop = document.querySelector<HTMLElement>('.ne-ui-boundary-popover')
  if (!pop) return
  const overlay = pop.offsetParent
  if (!overlay) return
  // 定位基准：光标前的 / 字符（输入 / 后 selection 焦点可能已移入弹窗，用文本节点定位）
  const engine = document.querySelector('.ne-engine')
  let caretY: number | null = null
  if (engine) {
    const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT)
    let node: Node | null
    while ((node = walker.nextNode())) {
      const t = node.textContent || ''
      if (t.endsWith('/')) {
        const range = document.createRange()
        range.setStart(node, t.length - 1)
        range.setEnd(node, t.length)
        const rect = range.getBoundingClientRect()
        caretY = rect.y + rect.height
        break
      }
    }
  }
  if (caretY === null) return
  const popH = pop.getBoundingClientRect().height
  const overlayY = overlay.getBoundingClientRect().y
  // 上方可用空间（编辑器工具栏底部到光标之间），工具栏下方内容区不可遮挡
  const toolbar = document.querySelector<HTMLElement>('.ne-ui')
  const toolbarBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0
  const spaceAbove = caretY - toolbarBottom - 8
  const newTop = spaceAbove >= popH
    ? caretY - popH - 8 - overlayY   // 上方放得下：弹窗在 / 上方
    : caretY + 8 - overlayY          // 上方放不下：弹窗在 / 下方（引擎 lock-to-bottom 语义）
  pop.style.top = `${newTop}px`
}

/** 监听 slash 弹窗出现并自动修正位置（组件卸载时断开） */
function bindSlashPopupFix() {
  slashPosObserver = new MutationObserver(() => {
    if (document.querySelector('.ne-ui-boundary-popover')) {
      requestAnimationFrame(fixSlashPopupPosition)
    }
  })
  slashPosObserver.observe(document.body, { childList: true, subtree: true })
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
    const contentLen = content.length
    console.log(`%c[Save] flushPendingSave → docId=${docId}, title="${title}", contentLen=${contentLen}`, 'color:#4F6DF7;font-weight:bold')
    pendingSave = null
    store.saveDocument(docId, { title, content }).then(() => {
      console.log(`%c[Save] ✅ 保存成功 docId=${docId}`, 'color:#16A34A')
    }).catch(e => {
      console.error(`[Save] ❌ 保存失败 docId=${docId}:`, e)
    })
  } else {
    console.log('%c[Save] flushPendingSave → 无待保存内容', 'color:#9CA3AF')
  }
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
}

/**
 * 粘贴清理：图片放行（微信截图等走原生），HTML/Markdown/纯文本走白名单清理。
 * capture 阶段拦截，确保在编辑器引擎处理前 preventDefault。
 */
function handleEditorPaste(e: ClipboardEvent) {
  const result = cleanPaste(e)
  if (!result.handled) return
  e.preventDefault()
  e.stopPropagation()
  if (result.html) {
    // appendContent 内部调用 execCommand("insertAtSelection", "text/html", content)，
    // 在光标处插入清理后的 HTML（命名虽叫 append，实为光标处插入）
    try {
      editorRef.value?.appendContent(result.html, false)
    } catch (err) {
      console.error('[Editor] 粘贴插入失败:', err)
    }
  }
}

/**
 * 失焦立即保存：焦点离开编辑器容器时主动 flush，避免必须等 2 秒防抖。
 * 注意：不能用 document 全局 focusout 监听——编辑器内部操作（删除/选中/快捷键）
 * 会频繁触发 DOM 焦点变化，误判为"离开编辑器"导致 flush 竞态，
 * 造成内容删不掉、快捷键失效等问题。
 * 改为绑定到 .editor-scroll-wrap 容器上的 blur 事件，仅在焦点真正离开编辑器时触发。
 */
function handleEditorBlur(e: Event) {
  if (!pendingSave) return
  const fe = e as FocusEvent
  const related = fe.relatedTarget as Node | null
  const editorWrap = document.querySelector('.editor-scroll-wrap')
  if (editorWrap && related && editorWrap.contains(related)) return
  flushPendingSave()
}

/** 窗口关闭前兜底保存 */
function handleBeforeUnload() {
  flushPendingSave()
}

/** 绑定/解绑编辑器容器 blur 监听（onLoad 后 DOM 就绪才能绑定） */
let editorBlurBound = false
function bindEditorBlur() {
  if (editorBlurBound) return
  const editorWrap = document.querySelector('.editor-scroll-wrap')
  if (!editorWrap) return
  editorWrap.addEventListener('blur', handleEditorBlur as EventListener)
  editorBlurBound = true
}
function unbindEditorBlur() {
  const editorWrap = document.querySelector('.editor-scroll-wrap')
  if (editorWrap) editorWrap.removeEventListener('blur', handleEditorBlur as EventListener)
  editorBlurBound = false
}

/** 包装 tab 切换：先保存未落盘修改，清理待注入定时器，再切文档并加载目标内容 */
async function switchTabWithFlush(docId: string) {
  saveCursorOffset()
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
  saveCursorOffset()
  flushPendingSave()
  clearInjectTimer()
  cursorOffsets.delete(docId)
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
    // 大纲只保留 1-3 级标题（PRD：456 级不显示）
    const headings = doc.querySelectorAll('h1, h2, h3')
    const items: OutlineItem[] = []
    headings.forEach((h, idx) => {
      const level = parseInt(h.tagName.substring(1))
      if (level > 3) return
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
  const headingEls = engine.querySelectorAll('ne-h1, ne-h2, ne-h3')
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
const contextMenuEl = ref<HTMLElement | null>(null)

// ── 新建分类弹窗（支持根目录/同级/子级） ──
const newCatParentId = ref<string | null>(null)
const newCatInputRef = ref<HTMLInputElement | null>(null)
function openNewCat(parentId: string | null = null) {
  newCatParentId.value = parentId
  newCatName.value = ''
  showNewCatModal.value = true
}
watch(showNewCatModal, async (v) => {
  if (!v) return
  await nextTick()
  newCatInputRef.value?.focus()
})

// ── 重命名弹窗（分类/文档通用，PRD 样式对齐 TODO） ──
const renameTarget = ref<{node: any, type: 'category' | 'doc'} | null>(null)
const renameValue = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)
const renameVisible = computed({
  get: () => renameTarget.value !== null,
  set: (v: boolean) => { if (!v) renameTarget.value = null },
})
function openRename(node: any, type: 'category' | 'doc') {
  renameTarget.value = {node, type}
  renameValue.value = type === 'category' ? node.name : node.title
}
async function onRenameConfirm() {
  const t = renameTarget.value
  if (!t) return
  const name = renameValue.value.trim()
  if (!name) return
  if (t.type === 'category') {
    await store.renameCategory(t.node.id, name)
  } else {
    await store.saveDocument(t.node.id, {title: name})
  }
  renameTarget.value = null
}
watch(renameVisible, async (v) => {
  if (!v) return
  await nextTick()
  renameInputRef.value?.focus()
  renameInputRef.value?.select()
})

// ── 删除确认弹窗（分类/文档，PRD 样式对齐 TODO） ──
function countCategoryDocs(node: any): number {
  let n = (node.docs || []).length
  for (const c of node.children || []) n += countCategoryDocs(c)
  return n
}
const confirmDeleteCat = ref<any>(null)
const confirmDeleteCatVisible = computed({
  get: () => confirmDeleteCat.value !== null,
  set: (v: boolean) => { if (!v) confirmDeleteCat.value = null },
})
const deleteCatDocCount = computed(() => confirmDeleteCat.value ? countCategoryDocs(confirmDeleteCat.value) : 0)
async function onConfirmDeleteCat() {
  if (!confirmDeleteCat.value) return
  await store.deleteCategory(confirmDeleteCat.value.id)
  confirmDeleteCat.value = null
}
const confirmDeleteDoc = ref<any>(null)
const confirmDeleteDocVisible = computed({
  get: () => confirmDeleteDoc.value !== null,
  set: (v: boolean) => { if (!v) confirmDeleteDoc.value = null },
})
async function onConfirmDeleteDoc() {
  if (!confirmDeleteDoc.value) return
  await store.deleteDocument(confirmDeleteDoc.value.id)
  confirmDeleteDoc.value = null
}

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

  // 保存当前文档光标位置
  saveCursorOffset()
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
  console.log(`%c[Change] handleEditorChange → contentLen=${value.length}`, 'color:#5C6370')
  editorContent.value = value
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
          // 光标必须落在最后一个块元素内部（段落/标题/列表项），
          // 引擎的 selection-observer 才能把 DOM 光标同步到文档模型；
          // 直接放在引擎根容器上会导致引擎内部光标停留在文档开头（回车跳回开头）。
          const blocks = engine.querySelectorAll('ne-p, ne-h1, ne-h2, ne-h3, ne-h4, ne-h5, ne-h6, ne-oli, ne-ul, ne-li')
          const last = blocks[blocks.length - 1]
          const sel = window.getSelection()
          const range = document.createRange()
          range.selectNodeContents(last || engine)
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
  if (pendingContent.value === null) {
    console.log('%c[Inject] tryInjectPending → pendingContent 为 null，跳过', 'color:#9CA3AF')
    return
  }
  const content = pendingContent.value
  const contentLen = content.length
  console.log(`%c[Inject] tryInjectPending → 准备注入，contentLen=${contentLen}, editorLoaded=${editorLoaded}`, 'color:#4F6DF7;font-weight:bold')
  pendingContent.value = null
  if (injectTimer) clearTimeout(injectTimer)
  // 编辑器 onLoad 触发时，yuque-editor-core 的 vue 组件内部 api 还未赋值
  // 所以不能用 editorRef.value.setContent 立即注入，需要等下一个事件循环
  injectTimer = setTimeout(() => {
    injectTimer = null
    try {
      if (editorRef.value && typeof editorRef.value.setContent === 'function') {
        console.log(`%c[Inject] ✅ setContent 调用，contentLen=${contentLen}`, 'color:#16A34A')
        editorRef.value.setContent(content, 'text/html')
        editorContent.value = content
        isSwitching.value = false
        setTimeout(parseOutline, 200)

        // 恢复光标位置（有记录则恢复到之前位置，无记录则聚焦到首个段落）
        setTimeout(() => {
          const docId = store.activeTabId
          if (docId && cursorOffsets.has(docId)) {
            restoreCursorOffset(docId)
          } else {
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
          }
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
  console.log(`%c[Load] handleEditorLoad 触发，activeTabId=${store.activeTabId}, pendingContent=${pendingContent.value !== null ? `len=${pendingContent.value.length}` : 'null'}`, 'color:#4F6DF7;font-weight:bold')
  isEditorLoading.value = false
  editorLoaded = true
  // 绑定编辑器容器 blur 监听（仅在焦点真正离开编辑器时触发 flush）
  bindEditorBlur()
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
  // 修正 slash 快捷插入弹窗定位（滚动容器与引擎 scrollNode 不一致的补偿）
  bindSlashPopupFix()
  tryInjectPending()

  // ── 图片双击预览 ──
  setTimeout(async () => {
    const container = document.querySelector('.editor-scroll-wrap')
    if (!container) return
    // 绑定守卫：.editor-scroll-wrap 是 YuqueRichText 的父容器，切换文档时
    // YuqueRichText 重建触发 onLoad，但 container 始终是同一个 DOM。
    // 若不拦截，dblclick 监听器会叠加 N 个 → N 个 viewerjs 模态层重叠，
    // 关闭预览时叉号要点 N 次才能关完。同一容器只绑定一次。
    if ((container as any).__imageViewerBound) return
    ;(container as any).__imageViewerBound = true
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
  // 边缘避让：菜单不超出视口（PRD 交互原型）
  nextTick(() => {
    const el = contextMenuEl.value
    if (!el || !contextMenu.value.visible) return
    const rect = el.getBoundingClientRect()
    let {x, y} = contextMenu.value
    if (x + rect.width > window.innerWidth) x = window.innerWidth - rect.width - 8
    if (y + rect.height > window.innerHeight) y = window.innerHeight - rect.height - 8
    if (x < 8) x = 8
    if (y < 8) y = 8
    contextMenu.value.x = x
    contextMenu.value.y = y
  })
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
      openNewCat(node.parentId || null)
    } else if (action === 'newSub') {
      openNewCat(node.id)
    } else if (action === 'newDoc') {
      // 在当前分类下新增文档
      await createDocument(node.id)
      expandedKeys.value.add(node.id)
    } else if (action === 'rename') {
      openRename(node, 'category')
    } else if (action === 'renameDoc') {
      openRename(node, 'doc')
    } else if (action === 'moveDoc') {
      // 打开移动弹窗，选择目标分类
      moveTargetDoc.value = node
      moveTargetCatId.value = ''
      showMoveDocModal.value = true
    } else if (action === 'exportDocWord') {
      await systemApi.exportWord(node.id)
    } else if (action === 'delete') {
      confirmDeleteCat.value = node
    } else if (action === 'deleteDoc') {
      confirmDeleteDoc.value = node
    }
  } catch (e) {
    console.error('菜单操作失败:', e)
    alert('操作失败: ' + (e instanceof Error ? e.message : String(e)))
  }
}

async function createCategory() {
  const name = newCatName.value.trim()
  if (!name) return
  const parentId = newCatParentId.value
  showNewCatModal.value = false
  newCatName.value = ''
  newCatParentId.value = null
  await nextTick()
  try {
    await store.addCategory(name, parentId)
    if (parentId) expandedKeys.value.add(parentId)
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
watch(editorContent, (newVal) => {
  if (!store.currentDoc) return
  // 切换中：editorContent 被主动清空，禁止记录空快照（防覆盖保存）
  if (isSwitching.value) {
    console.log(`%c[Watch] editorContent 变化被忽略（isSwitching=true），len=${newVal.length}`, 'color:#D97706')
    return
  }
  // 切换/注入未完成时（pendingContent 尚存）不记录空内容快照，
  // 防止"切换瞬间清空 editorContent"把新文档覆盖为空（防抖保存竞态）
  if (pendingContent.value !== null && !editorContent.value) {
    console.log(`%c[Watch] editorContent 变化被忽略（pendingContent 尚存且内容为空），len=${newVal.length}`, 'color:#D97706')
    return
  }
  console.log(`%c[Watch] editorContent 变化 → 记录快照 docId=${store.currentDoc.id}, contentLen=${newVal.length}`, 'color:#4F6DF7')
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
  console.log('%c[Lifecycle] onMounted 开始', 'color:#D97706;font-weight:bold')
  // 加载设置（slash 组件/工具栏显隐），完成后编辑器 onLoad 会自动应用
  await settings.load()
  applyToolbarHide()
  applyHeadingStyle()
  document.addEventListener('keydown', handleSlashInList)
  // 粘贴清理：capture 拦截在编辑器引擎处理前处理
  // 失焦保存：在编辑器容器 blur 时触发（见 bindEditorBlur），不在全局 focusout 监听
  // 窗口关闭前兜底保存
  document.addEventListener('paste', handleEditorPaste, true)
  window.addEventListener('beforeunload', handleBeforeUnload)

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
    ['highlightYellow', r => r.setBgColor('#FFD666')],
    ['highlightRed', r => r.setBgColor('#FFA39E')],
    ['highlightGreen', r => r.setBgColor('#95DE64')],
    ['highlightBlue', r => r.setBgColor('#69B1FF')],
    ['highlightPink', r => r.setBgColor('#FF85C0')],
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
  console.log(`%c[Lifecycle] onMounted → 文档列表加载完成，activeTabId=${store.activeTabId}, openTabs=${store.openTabs.length}`, 'color:#D97706')

  // 组件重新挂载时（如从设置页切回），恢复当前活动文档的内容
  // loadDocuments 返回的列表不含 content，需要单独加载完整内容
  if (store.activeTabId) {
    console.log(`%c[Lifecycle] onMounted → 加载活动文档内容 docId=${store.activeTabId}`, 'color:#D97706')
    await store.loadDocContent(store.activeTabId)
    const doc = store.currentDoc
    if (doc) {
      const contentLen = (doc.content || '').length
      console.log(`%c[Lifecycle] onMounted → 文档内容已加载 docId=${doc.id}, title="${doc.title}", contentLen=${contentLen}`, 'color:#D97706;font-weight:bold')
      pendingContent.value = doc.content || ''
      docTitle.value = doc.title
      isSwitching.value = true
      isEditorLoading.value = true
      // 若编辑器已完成加载（onLoad 早于内容就绪），主动触发注入。
      // 注意：不能在此处把 editorLoaded 重置为 false——script setup 每次实例化时
      // 该变量本就是 false，重置只会覆盖"onLoad 已触发"的真实状态，
      // 导致 tryInjectPending 永假、内容永远无法注入（模块切回后内容不显示的回归根因）。
      if (editorLoaded) tryInjectPending()
    } else {
      console.log('%c[Lifecycle] onMounted → currentDoc 为 null，无内容可恢复', 'color:#DC2626')
    }
  } else {
    console.log('%c[Lifecycle] onMounted → 无 activeTabId，跳过内容恢复', 'color:#9CA3AF')
  }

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
  saveCursorOffset()
  flushPendingSave()
  document.removeEventListener('keydown', handleSlashInList)
  document.removeEventListener('paste', handleEditorPaste, true)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  unbindEditorBlur()
  slashPosObserver?.disconnect()
  slashPosObserver = null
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
          <FolderOutlined class="sidebar-title-icon" />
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
        <button class="footer-btn" @click="openNewCat()">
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

      <!-- 全文搜索 -->
      <div class="kb-search-wrap">
        <a-input-search
          v-model:value="searchText"
          placeholder="搜索知识库/日志(≥2 字)"
          allow-clear
          style="width: 260px"
          @search="onSearch"
        />
        <div v-if="searchResults.length > 0" class="kb-search-results">
          <div
            v-for="r in searchResults"
            :key="r.docType + r.docId"
            class="kb-search-item"
            @click="openSearchResult(r)"
          >
            <span class="kb-search-type">{{ r.docType === 'knowledge' ? '知识' : '日志' }}</span>
            <span class="kb-search-title">{{ r.title || '(无标题)' }}</span>
            <span class="kb-search-snippet">{{ r.snippet }}</span>
          </div>
        </div>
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
              @load="handleEditorLoad"
              @error="handleEditorError"
            />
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
        <div class="empty-icon"><FileOutlined /></div>
        <p class="empty-text">选择左侧文档开始编辑</p>
      </div>
    </main>

    <!-- 右键菜单 -->
    <Teleport to="body">
      <div
        v-if="contextMenu.visible"
        ref="contextMenuEl"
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
          <div class="menu-item" @click="handleMenuAction('exportDocWord')">
            <FileWordOutlined /> 导出 Word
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
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :destroyOnClose="true"
      @cancel="showNewCatModal = false"
    >
      <label class="rename-label">分类名称</label>
      <input ref="newCatInputRef" v-model="newCatName" class="rename-input"
             placeholder="输入分类名称" maxlength="50"
             @keyup.enter="createCategory" @keyup.esc="showNewCatModal = false" />
      <div class="modal-actions">
        <a-button @click="showNewCatModal = false">取消</a-button>
        <a-button type="primary" @click="createCategory">创建</a-button>
      </div>
    </a-modal>

    <!-- 重命名弹窗（分类/文档通用） -->
    <a-modal
      v-model:open="renameVisible"
      :title="renameTarget?.type === 'category' ? '重命名分类' : '重命名文档'"
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :destroyOnClose="true"
      @cancel="renameTarget = null"
    >
      <label class="rename-label">{{ renameTarget?.type === 'category' ? '分类名称' : '文档标题' }}</label>
      <input ref="renameInputRef" v-model="renameValue" class="rename-input"
             placeholder="输入新名称" maxlength="100"
             @keyup.enter="onRenameConfirm" @keyup.esc="renameTarget = null" />
      <div class="modal-actions">
        <a-button @click="renameTarget = null">取消</a-button>
        <a-button type="primary" @click="onRenameConfirm">确认</a-button>
      </div>
    </a-modal>

    <!-- 删除确认弹窗（分类） -->
    <a-modal
      v-model:open="confirmDeleteCatVisible"
      title="删除分类"
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :maskClosable="true"
      @cancel="confirmDeleteCat = null"
    >
      <div class="confirm-content">
        <div class="confirm-icon-wrap">
          <svg class="icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <div>
          <p class="text-body">确定要删除分类 <span class="confirm-warn">{{ confirmDeleteCat?.name }}</span> 吗？</p>
          <p class="text-caption mt-1">该分类及其子分类下共有 <span class="confirm-warn">{{ deleteCatDocCount }}</span> 篇文档，删除后文档将一并清除且不可恢复。</p>
        </div>
      </div>
      <div class="modal-actions">
        <a-button @click="confirmDeleteCat = null">取消</a-button>
        <a-button type="primary" danger @click="onConfirmDeleteCat">确认删除</a-button>
      </div>
    </a-modal>

    <!-- 删除确认弹窗（文档） -->
    <a-modal
      v-model:open="confirmDeleteDocVisible"
      title="删除文档"
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :maskClosable="true"
      @cancel="confirmDeleteDoc = null"
    >
      <div class="confirm-content">
        <div class="confirm-icon-wrap">
          <svg class="icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        </div>
        <div>
          <p class="text-body">确定要删除文档 <span class="confirm-warn">{{ confirmDeleteDoc?.title }}</span> 吗？</p>
          <p class="text-caption mt-1">删除后不可恢复。</p>
        </div>
      </div>
      <div class="modal-actions">
        <a-button @click="confirmDeleteDoc = null">取消</a-button>
        <a-button type="primary" danger @click="onConfirmDeleteDoc">确认删除</a-button>
      </div>
    </a-modal>

    <!-- 移动文档弹窗 -->
    <a-modal
      v-model:open="showMoveDocModal"
      title="移动文档到"
      width="400px"
      wrapClassName="zhixu-modal"
      :ok-button-props="{ disabled: !moveTargetCatId }"
      ok-text="移动"
      cancel-text="取消"
      @ok="confirmMoveDoc"
      :destroyOnClose="true"
    >
      <p class="mb-2 text-caption">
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
  background: var(--card);
}

/* 左侧边栏（背景与编辑区一致） */
.kb-sidebar {
  width: 260px;
  flex-shrink: 0;
  min-width: 0;
  background: var(--card);
  border-right: 1px solid var(--border);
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
  color: var(--ink);
}

.sidebar-title-icon {
  color: var(--primary);
  font-size: 15px;
}

.icon-btn {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--ink-2);
  transition: all 0.15s;
}

.icon-btn:hover:not(:disabled) {
  background: var(--muted);
  color: var(--primary);
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.search-box {
  margin: 0 8px 8px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 4px 8px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.search-icon {
  color: var(--ink-3);
  font-size: 12px;
}

.search-input {
  flex: 1;
  border: none;
  outline: none;
  font-size: 13px;
  background: transparent;
  color: var(--ink);
}

.search-input::placeholder {
  color: var(--ink-3);
}

.search-clear {
  border: none;
  background: transparent;
  color: var(--ink-3);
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
  color: var(--ink);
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
  background: var(--muted);
}

.tree-item.active {
  background: rgba(79, 109, 247, 0.10);
  color: var(--primary);
}

/* 分类节点 */
.cat-item {
  font-weight: 500;
}

/* 文档节点 */
.doc-item {
  color: var(--ink-2);
  font-weight: 400;
}

.doc-item .tree-icon {
  color: var(--ink-3);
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
  color: var(--ink-3);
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
  color: var(--ink-3);
}

.cat-item .tree-icon {
  color: var(--primary);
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
  color: var(--ink-3);
  background: var(--muted);
  border-radius: var(--radius-full);
  padding: 0 5px;
  line-height: 16px;
  flex-shrink: 0;
  min-width: 16px;
  text-align: center;
}

.tree-item.active .tree-count {
  background: rgba(79, 109, 247, 0.15);
  color: var(--primary);
}

/* 搜索结果 */
.search-results {
  padding: 0 8px;
}

.search-count {
  font-size: 11px;
  color: var(--ink-3);
  margin-bottom: 4px;
  padding: 0 4px;
}

.search-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  margin-bottom: 1px;
  transition: background 0.12s;
}

.search-item:hover {
  background: var(--muted);
}

.search-item.active {
  background: rgba(79, 109, 247, 0.10);
}

.search-item-icon {
  font-size: 12px;
  color: var(--ink-3);
}

.search-item-info {
  flex: 1;
  min-width: 0;
}

.search-item-title {
  font-size: 12.5px;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-empty {
  padding: 16px 12px;
  text-align: center;
  color: var(--ink-3);
  font-size: 12px;
}

/* 侧边栏底部 */
.sidebar-footer {
  padding: 8px;
  border-top: 1px solid var(--border);
  display: flex;
  gap: 6px;
}

.footer-btn {
  flex: 1;
  text-align: center;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--card);
  cursor: pointer;
  font-size: 11px;
  color: var(--ink-2);
  transition: all 0.15s;
}

.footer-btn:hover {
  border-color: var(--primary);
  color: var(--primary);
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
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 10px;
  background: var(--card);
  overflow: hidden;
  flex-shrink: 0;
  min-width: 0;
  width: 100%;
}

.tabs-empty {
  color: var(--ink-3);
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
  color: var(--ink-2);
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
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--ink-2);
  font-size: 12px;
  cursor: pointer;
  flex-shrink: 0;
}
.tabs-more-btn:hover {
  color: var(--primary);
  border-color: var(--primary);
}

.tab:hover {
  background: var(--muted);
}

.tab.active {
  background: var(--card);
  color: var(--ink);
  border-color: var(--border);
  box-shadow: var(--shadow-1);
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
  background: var(--primary);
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
  background: var(--muted);
}

/* 编辑区域 - 基础容器 */
.editor-layout {
  flex: 1;
  position: relative;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--card);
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
/* slash 弹窗层级高于顶部工具栏（工具栏 sticky z-index 100），避免被遮挡 */
.editor-layout :deep(.ne-slash-overlay),
.editor-layout :deep(.ne-ui-boundary-popover) {
  z-index: 200 !important;
}

/* 光标更醒目：亮蓝（块状 caret-shape 已按用户要求恢复默认细光标） */
.editor-layout :deep(.ne-engine) {
  caret-color: var(--primary) !important;
}

/* 图片默认边框：与表格默认边框一致（1px solid #E7E9E8）。
   加在 img 本身上，边框随图片尺寸缩放自然贴合（含拖拽调整大小）。 */
.editor-layout :deep(img.ne-image) {
  border: 1px solid var(--border);
  box-sizing: border-box;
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
  background: var(--card) !important;
  height: 42px !important;
  min-height: 42px !important;
  border-bottom: 1px solid var(--border) !important;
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
  background: var(--card);
  border-left: 1px solid var(--border);
}

.outline-header {
  height: 42px;
  display: flex;
  align-items: center;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  border-bottom: 1px solid var(--border);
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
  color: var(--ink-2);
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
  background: var(--muted);
  color: var(--primary);
}

.outline-item:hover::before {
  background: var(--primary);
}

.outline-item.level-1 { font-size: 13px; font-weight: 600; color: var(--ink); }
.outline-item.level-2 { padding-left: 32px; }
.outline-item.level-2::before { left: 12px; }
.outline-item.level-3 { padding-left: 44px; font-size: 12px; color: var(--ink-2); }
.outline-item.level-3::before { left: 24px; }

.outline-empty {
  padding: 16px;
  font-size: 12px;
  color: var(--ink-3);
  text-align: center;
}

.doc-header {
  padding: 16px 40px 0;
  flex-shrink: 0;
  min-width: 0;
  width: 100%;
  border-bottom: 1px solid var(--border);
}

.doc-title {
  width: 100%;
  max-width: none;
  font-size: 32px;   /* 方案B：26→32，形成 文档标题32 > H1 28 > H2 24 层级 */
  font-weight: 700;
  border: none;
  outline: none;
  background: transparent;
  color: var(--ink);
  padding: 0 0 10px;
  line-height: 1.3;
  margin-bottom: 0;
  font-family: inherit;
}

.doc-title::placeholder {
  color: var(--ink-3);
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
  background: var(--card);
  z-index: 10;
  color: var(--ink-2);
  font-size: 13px;
}

.loading-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--muted);
  border-top-color: var(--primary);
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
  color: var(--ink);
  margin-bottom: 8px;
}

.empty-desc {
  font-size: 14px;
  color: var(--ink-2);
  margin-bottom: 24px;
}

.empty-icon {
  font-size: 52px;
  color: var(--ink-3);
  margin-bottom: 16px;
}

.empty-text {
  font-size: 14px;
  color: var(--ink-2);
}

/* 右键菜单（PRD 交互原型：白底 + 1px 边框 + 圆角 md + shadow-2） */
.context-menu {
  position: fixed;
  z-index: 10000;
  min-width: 160px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 6px;
  user-select: none;
}

.menu-item {
  padding: 7px 10px;
  cursor: pointer;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--ink-2);
  transition: background 140ms ease, color 140ms ease;
  border-radius: var(--radius-sm);
}

.menu-item:hover {
  background: var(--muted);
  color: var(--ink);
}

.menu-item.danger {
  color: var(--state-error);
}

.menu-item.danger:hover {
  background: rgba(220, 38, 38, 0.08);
}

.menu-divider {
  height: 1px;
  background: var(--border);
  margin: 4px 6px;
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
  background: var(--color-neutral-300);
  border-radius: 3px;
}

.tree-container::-webkit-scrollbar-thumb:hover {
  background: var(--color-neutral-400);
}

/* ── 全文搜索 ── */
.kb-search-wrap {
  position: relative;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border);
  background: var(--card);
  display: flex;
  align-items: center;
  gap: 8px;
}
.kb-search-results {
  position: absolute;
  top: calc(100% + 4px);
  left: 12px;
  right: 12px;
  z-index: 60;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  max-height: 320px;
  overflow-y: auto;
  padding: 4px;
}
.kb-search-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: background 140ms ease;
}
.kb-search-item:hover { background: var(--muted); }
.kb-search-type {
  flex-shrink: 0;
  font-size: 10px;
  color: var(--primary);
  background: rgba(79, 109, 247, 0.10);
  border-radius: var(--radius-sm);
  padding: 1px 6px;
}
.kb-search-title {
  flex-shrink: 0;
  max-width: 160px;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kb-search-snippet {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--ink-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

</style>
