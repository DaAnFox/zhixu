<script lang="ts" setup>
import {onMounted, ref, computed, watch, nextTick, onUnmounted} from 'vue'
import {useNotesStore} from '../stores/notes'
import {useSettingsStore} from '../stores/settings'
import {toolbarOptions, FONT_SCHEMES} from '../config/settings-schema'
import {cleanPaste} from '../utils/paste-cleaner'
import {YuqueRichText} from 'yuque-editor-core/vue'
import type {YuqueEditorRef, UploadResult} from 'yuque-editor-core/editor'
import type {Diary} from '../types/models'

const store = useNotesStore()
const settings = useSettingsStore()

const editorRef = ref<YuqueEditorRef | null>(null)

/** 四档字号方案：正文与标题联动（与知识模块一致） */
const fontScheme = computed(() => {
  const s = settings.getValue('diary', 'fontSizeScheme')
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

const diaryTitleDraft = ref('')
let titleTimer: ReturnType<typeof setTimeout> | null = null

// ── PRD：搜索日志 ──
const searchQuery = ref('')
const filteredDiaries = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return []
  return store.allDiaries.filter(d =>
    (d.title || '').toLowerCase().includes(q) ||
    (d.content || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').toLowerCase().includes(q)
  )
})

// ── PRD：日期树 / 标签树（只显示有数据，支持折叠展开） ──
const treeMode = ref<'date' | 'tag'>('date')
const expandedKeys = ref<Set<string>>(new Set())
function isExpanded(key: string): boolean {
  return expandedKeys.value.has(key)
}
function toggleExpand(key: string) {
  const s = new Set(expandedKeys.value)
  if (s.has(key)) s.delete(key)
  else s.add(key)
  expandedKeys.value = s
}
/**
 * 只展开指定日期所在年/月目录（默认聚焦当前编辑日期，不全部展开）。
 * 保留用户已手动展开的其他节点，避免打断浏览。
 */
function expandToDate(date: string) {
  const [y, m] = date.split('-')
  const s = new Set(expandedKeys.value)
  s.add(`y-${y}`)
  s.add(`m-${y}-${m}`)
  expandedKeys.value = s
}

const dateTree = computed(() => {
  const map: Record<string, Record<string, Diary[]>> = {}
  for (const d of store.allDiaries) {
    // 不显示未来日期（与"不能写未来日志"一致）
    if (d.date > todayStr) continue
    const [y, m] = d.date.split('-')
    if (!map[y]) map[y] = {}
    if (!map[y][m]) map[y][m] = []
    map[y][m].push(d)
  }
  return Object.keys(map).sort((a, b) => (a > b ? 1 : -1)).map(y => ({
    year: y,
    months: Object.keys(map[y]).sort((a, b) => (a > b ? 1 : -1)).map(m => ({
      month: m,
      diaries: map[y][m].sort((a, b) => (a.date > b.date ? 1 : -1)),
    })),
  }))
})
const tagTree = computed(() => {
  const map: Record<string, Diary[]> = {}
  for (const d of store.allDiaries) {
    if (d.date > todayStr) continue
    for (const t of d.tags || []) {
      if (!map[t]) map[t] = []
      map[t].push(d)
    }
  }
  return Object.keys(map).sort().map(t => ({ tag: t, diaries: map[t] }))
})

// ── PRD：写今天的日志 ──
function writeToday() {
  store.selectDate(new Date().toISOString().slice(0, 10))
  treeMode.value = 'date'
}

// ── PRD：日志节点右键删除（物理删除，需确认） ──
const contextMenu = ref<{x: number, y: number, diary: Diary | null}>({x: 0, y: 0, diary: null})
const contextMenuEl = ref<HTMLElement | null>(null)
function openDiaryMenu(d: Diary, e: MouseEvent) {
  e.preventDefault()
  contextMenu.value = {x: e.clientX, y: e.clientY, diary: d}
  // 边缘避让：菜单不超出视口（与 TODO/知识模块一致）
  nextTick(() => {
    const el = contextMenuEl.value
    if (!el || !contextMenu.value.diary) return
    const rect = el.getBoundingClientRect()
    let {x, y} = contextMenu.value
    if (x + rect.width > window.innerWidth) x = window.innerWidth - rect.width - 8
    if (y + rect.height > window.innerHeight) y = window.innerHeight - rect.height - 8
    if (x < 8) x = 8
    if (y < 8) y = 8
    contextMenu.value.x = x
    contextMenu.value.y = y
  })
}
function closeDiaryMenu() {
  contextMenu.value.diary = null
}
function requestDeleteDiary() {
  const d = contextMenu.value.diary
  if (!d) return
  closeDiaryMenu()
  confirmDeleteDiary.value = d
}
const confirmDeleteDiary = ref<Diary | null>(null)
const confirmDeleteDiaryVisible = computed({
  get: () => confirmDeleteDiary.value !== null,
  set: (v: boolean) => { if (!v) confirmDeleteDiary.value = null },
})
async function onConfirmDeleteDiary() {
  if (!confirmDeleteDiary.value) return
  const id = confirmDeleteDiary.value.id
  confirmDeleteDiary.value = null
  // 删除前先落盘当前未保存的修改（若删的是当前编辑的日记，flush 会用快照 id 安全落盘）
  flushPendingSave()
  await store.removeDiary(id)
}

// ── 标签管理弹窗（PRD：列表 + 使用计数 + 删除确认） ──
const showTagManager = ref(false)
const tagManagerNew = ref('')
const tagEdits = ref<Record<string, string>>({})
const pendingDeleteTag = ref<string | null>(null)
const tagCounts = computed(() => {
  const counts: Record<string, number> = {}
  for (const d of store.allDiaries) {
    for (const t of d.tags || []) counts[t] = (counts[t] || 0) + 1
  }
  return counts
})
/** 打开弹窗时初始化编辑值 */
function openTagManager() {
  tagEdits.value = {}
  for (const t of store.tags) tagEdits.value[t] = t
  pendingDeleteTag.value = null
  showTagManager.value = true
}
async function onAddTagManager() {
  if (!tagManagerNew.value.trim()) return
  await store.addTag(tagManagerNew.value.trim())
  tagEdits.value[tagManagerNew.value.trim()] = tagManagerNew.value.trim()
  tagManagerNew.value = ''
}
/** 重命名标签 */
async function onRenameTag(oldTag: string) {
  const val = (tagEdits.value[oldTag] || oldTag).trim()
  if (!val || val === oldTag) return
  await store.renameTag(oldTag, val)
  delete tagEdits.value[oldTag]
  tagEdits.value[val] = val
}
/** 被引用清单（HTML：展示引用日志） */
function refsOf(tag: string) {
  return store.allDiaries
    .filter(d => (d.tags || []).includes(tag))
    .map(d => ({dateStr: d.date, title: d.title}))
    .sort((a, b) => (a.dateStr > b.dateStr ? 1 : -1))
}
function onRequestDeleteTag(t: string) {
  if (refsOf(t).length === 0) {
    store.removeTag(t)
    return
  }
  pendingDeleteTag.value = t
}
async function onConfirmDeleteTag() {
  if (!pendingDeleteTag.value) return
  await store.removeTag(pendingDeleteTag.value)
  pendingDeleteTag.value = null
}

// ── PRD：状态栏（字数 + 标签气泡 + 自动保存） ──
const saveState = ref<'idle' | 'saving' | 'saved'>('idle')
const charCount = computed(() => {
  const text = (diaryContent.value || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim()
  return text.length
})
const showTagPopover = ref(false)
const tagPopoverNew = ref('')
const currentDiaryTags = computed(() => store.currentDiary?.tags || [])
async function toggleDiaryTag(tag: string) {
  if (!store.currentDiary) return
  const current = [...(store.currentDiary.tags || [])]
  const updated = current.includes(tag) ? current.filter(t => t !== tag) : [...current, tag]
  await store.updateDiaryField('tags', updated)
  store.currentDiary.tags = updated
}
async function onAddTagPopover() {
  if (!tagPopoverNew.value.trim()) return
  await store.addTag(tagPopoverNew.value.trim())
  await toggleDiaryTag(tagPopoverNew.value.trim())
  tagPopoverNew.value = ''
}

/** 标签气泡失去焦点自动关闭（点击气泡外部） */
function onDocClickForPopover(e: MouseEvent) {
  if (!showTagPopover.value) return
  const el = e.target as HTMLElement
  if (!el.closest('.tag-bar-wrap')) {
    showTagPopover.value = false
  }
}

// 编辑器内容
const diaryContent = ref('')
let saveTimer: ReturnType<typeof setTimeout> | null = null
// 防抖保存快照：捕获触发时的 diaryId+content，避免切换日记后定时器写错对象（同知识模块思路）
let pendingSave: { diaryId: string; content: string } | null = null

/** 立即落盘未保存的修改（失焦/切换日记/关闭前调用） */
function flushPendingSave() {
  if (pendingSave) {
    const { diaryId, content } = pendingSave
    pendingSave = null
    saveState.value = 'saving'
    // 用快照 diaryId 而非 store.currentDiary：失焦/切换后 currentDiary 可能已变
    store.saveDiaryContent(diaryId, content).then(() => {
      saveState.value = 'saved'
      setTimeout(() => { if (saveState.value === 'saved') saveState.value = 'idle' }, 2000)
    }).catch(e => console.error('[Diary] 保存失败:', e))
  }
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
}

async function handleEditorChange(value: string) {
  diaryContent.value = value
  // 用 DOM 提取纯文本，可靠判断是否真的为空（处理 &nbsp; 等 HTML 实体）
  const tmp = document.createElement('div')
  tmp.innerHTML = value
  const plainText = (tmp.textContent || '').trim()
  if (!plainText) return
  // 没有当前日记时，首次输入内容时创建
  if (!store.currentDiary) {
    const d = await store.ensureDiary()
    if (!d) return
  }
  const diaryId = store.currentDiary!.id
  // 捕获快照：定时器触发时用快照，不读 store.currentDiary（避免切换后写错对象）
  pendingSave = { diaryId, content: value }
  if (saveTimer) clearTimeout(saveTimer)
  saveState.value = 'saving'
  saveTimer = setTimeout(flushPendingSave, 800)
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
    try {
      editorRef.value?.appendContent(result.html, false)
    } catch (err) {
      console.error('[Diary] 粘贴插入失败:', err)
    }
  }
}

/**
 * 失焦立即保存：焦点离开编辑器容器时主动 flush。
 * 改为绑定到编辑器容器 blur 事件，不用全局 focusout（同知识模块修复理由）。
 */
function handleEditorBlur(e: Event) {
  if (!pendingSave) return
  const fe = e as FocusEvent
  const related = fe.relatedTarget as Node | null
  const editorWrap = document.querySelector('.editor-layout')
  if (editorWrap && related && editorWrap.contains(related)) return
  flushPendingSave()
}

/** 窗口关闭前兜底保存 */
function handleBeforeUnload() {
  flushPendingSave()
}

/** 绑定/解绑编辑器容器 blur 监听 */
let editorBlurBound = false
function bindEditorBlur() {
  if (editorBlurBound) return
  const editorWrap = document.querySelector('.editor-layout')
  if (!editorWrap) return
  editorWrap.addEventListener('blur', handleEditorBlur as EventListener)
  editorBlurBound = true
}
function unbindEditorBlur() {
  const editorWrap = document.querySelector('.editor-layout')
  if (editorWrap) editorWrap.removeEventListener('blur', handleEditorBlur as EventListener)
  editorBlurBound = false
}

// 工具栏隐藏（设置）
const toolbarHideStyle = computed(() => {
  const hidden = new Set(settings.listFor('diary', 'toolbarHidden'))
  const rules = toolbarOptions
    .filter(o => hidden.has(o.name))
    .map(o => `.ne-editor ${o.cssSelector} { display: none !important; }`)
  return rules.length ? rules.join('\n') : ''
})
let toolbarHideStyleEl: HTMLStyleElement | null = null
function applyToolbarHide() {
  const css = toolbarHideStyle.value
  document.querySelectorAll('[data-toolbar-hide]').forEach(el => el.remove())
  toolbarHideStyleEl = null
  if (!css) return
  toolbarHideStyleEl = document.createElement('style')
  toolbarHideStyleEl.dataset.toolbarHide = '1'
  document.head.appendChild(toolbarHideStyleEl)
  toolbarHideStyleEl.textContent = css
}
watch(toolbarHideStyle, applyToolbarHide)

// slash 组件过滤
function applySlashFilter() {
  const editor = (document.querySelector('.ne-editor') as any)?.editor
  const sl = editor?._option?.slash
  if (!sl) return
  const inner = (sl._option || sl) as any
  if (typeof inner.filterOption !== 'function') return
  inner.filterOption = (config: any) => {
    if (!config || !Array.isArray(config.groups)) return config
    const hidden = new Set(settings.listFor('diary', 'slashHidden'))
    return {
      ...config,
      groups: config.groups
        .map((g: any) => ({...g, items: (g.items || []).filter((it: any) => !hidden.has(it?.name))}))
        .filter((g: any) => (g.items || []).length > 0),
    }
  }
}

function handleEditorLoad() {
  bindEditorBlur()
  setTimeout(() => applySlashFilter(), 500)
}
function handleEditorError(error: Error) {
  console.error('[YuqueEditor] Error:', error)
}

// 图片上传（与知识模块一致）
async function handleUploadImage(params: {
  type: 'url' | 'file' | 'base64'
  data: string | File
}): Promise<{ url: string; size: number; filename?: string }> {
  try {
    if (params.type === 'url') return {url: params.data as string, size: 0}
    let dataUrl: string
    let mimeType = 'image/png'
    if (params.type === 'file') {
      const file = params.data as File
      mimeType = file.type
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
    } else {
      dataUrl = params.data as string
    }
    if (dataUrl.length < 500 * 1024) return {url: dataUrl, size: dataUrl.length}
    const img = await loadImage(dataUrl)
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(img.naturalWidth, 1920)
    canvas.height = Math.round(img.naturalHeight * canvas.width / img.naturalWidth)
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    const out = canvas.toDataURL(mimeType === 'image/png' ? 'image/png' : 'image/jpeg', 0.8)
    return {url: out, size: out.length}
  } catch (e) {
    console.error('[UploadImage] 压缩失败:', e)
    return {url: params.data as string, size: 0}
  }
}
function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

// ── 日历 ──
const today = new Date()
const calYear = ref(today.getFullYear())
const calMonth = ref(today.getMonth() + 1)

// 通过日期树/搜索等途径切换日志日期时,日历自动同步到对应月份
watch(
  () => store.currentDate,
  (d) => {
    if (!d) return
    const [y, m] = d.split('-').map(Number)
    if (!y || !m) return
    calYear.value = y
    calMonth.value = m
  }
)
const todayStr = today.toISOString().slice(0, 10)
const daysInMonth = computed(() => new Date(calYear.value, calMonth.value, 0).getDate())
const firstDayOfWeek = computed(() => {
  const d = new Date(calYear.value, calMonth.value - 1, 1)
  return d.getDay() === 0 ? 6 : d.getDay() - 1
})
function prevMonth() {
  if (calMonth.value === 1) { calMonth.value = 12; calYear.value-- }
  else calMonth.value--
}
function nextMonth() {
  if (isCurrentMonth.value) return
  if (calMonth.value === 12) { calMonth.value = 1; calYear.value++ }
  else calMonth.value++
}
/** 是否显示当前月（到达当前月后禁止继续往后翻） */
const isCurrentMonth = computed(() =>
  calYear.value === today.getFullYear() && calMonth.value === today.getMonth() + 1
)
function isToday(d: number) {
  return `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}` === todayStr
}
function isSelected(d: number) {
  return `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}` === store.currentDate
}
function hasDiary(d: number) {
  return store.diaryDates.includes(`${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
}
/** 未来日期禁止选择（PRD：不能写未来日期的日志） */
function isFuture(d: number) {
  return `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}` > todayStr
}
function onSelectDate(d: number) {
  if (isFuture(d)) return
  store.selectDate(`${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
}
const weekDays = ['一', '二', '三', '四', '五', '六', '日']

// ── PRD：标题组成（固定默认「日期+周几」+ 自定义标题） ──
const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function weekdayOf(dateStr: string): string {
  return WEEKDAY_CN[new Date(dateStr + 'T00:00:00').getDay()]
}
/** 新默认标题：2026年8月5日 周三（日期 + 周几，固定不可删除） */
function defaultTitleOf(dateStr: string): string {
  const [y, m, d] = dateStr.split('-')
  return `${parseInt(y, 10)}年${parseInt(m, 10)}月${parseInt(d, 10)}日 ${weekdayOf(dateStr)}`
}
/** 旧默认标题：2026年08月05日随记（历史数据兼容，视为无自定义） */
function oldDefaultTitleOf(dateStr: string): string {
  const [y, m, d] = dateStr.split('-')
  return `${y}年${m}月${d}日随记`
}
/** 提取自定义标题部分（无自定义返回空串） */
function customTitleOf(title: string | undefined, dateStr: string): string {
  if (!title || !dateStr) return ''
  const prefix = defaultTitleOf(dateStr)
  if (title.startsWith(prefix)) return title.slice(prefix.length).trim()
  if (title === oldDefaultTitleOf(dateStr)) return ''
  // 历史纯自定义标题（无默认前缀）视为自定义部分
  return title.trim()
}
function hasCustomTitle(title: string | undefined, dateStr: string): boolean {
  return customTitleOf(title, dateStr) !== ''
}
/** 日期树条目标签：无自定义只显「5日 周三」，有自定义追加「- 标题」 */
function dayLabel(d: Diary): string {
  const day = parseInt(d.date.slice(8), 10)
  const base = `${day}日 ${weekdayOf(d.date)}`
  const custom = customTitleOf(d.title, d.date)
  return custom ? `${base} - ${custom}` : base
}
/** 标签树条目标签：无自定义显示默认标题（日期+周几），有自定义只显示自定义标题 */
function tagDiaryLabel(d: Diary): string {
  const custom = customTitleOf(d.title, d.date)
  return custom || defaultTitleOf(d.date)
}

// ── 标题（无下划线，直接编辑，实时保存） ──
/** 完整标题 = 固定默认（日期+周几）+ 自定义标题 */
function fullTitle(dateStr: string, custom: string): string {
  const c = custom.trim()
  return c ? `${defaultTitleOf(dateStr)} ${c}` : defaultTitleOf(dateStr)
}
function onTitleInput() {
  if (titleTimer) clearTimeout(titleTimer)
  titleTimer = setTimeout(async () => {
    const trimmed = diaryTitleDraft.value.trim()
    if (!trimmed) return
    // 没有日记但有自定义标题时，先创建再保存（防止只写标题不写正文的场景丢失）
    if (!store.currentDiary) {
      await store.ensureDiary()
    }
    if (store.currentDiary) {
      await store.updateDiaryField('title', fullTitle(store.currentDate, trimmed))
    }
  }, 800)
}
async function saveTitle() {
  if (titleTimer) clearTimeout(titleTimer)
  const trimmed = diaryTitleDraft.value.trim()
  // 没有日记但有自定义标题时，先创建日记再保存（确保 Enter 不落空）
  if (!store.currentDiary && trimmed) {
    await store.ensureDiary()
  }
  if (store.currentDiary) {
    await store.updateDiaryField('title', fullTitle(store.currentDate, trimmed))
  }
  // 标题输入完按 Enter 后，光标聚焦到编辑区内容末尾
  await nextTick()
  focusEditorEnd()
}

/** 聚焦编辑器并将光标定位到内容末尾 */
function focusEditorEnd() {
  const ref = editorRef.value
  // 路径 1：优先用 YuqueEditorRef 官方方法——insertBreakLine 可让光标落在新插入行末尾，随后清空它
  // 比 wordCount/focusToStart 更稳，因为 wordCount 的单位随引擎实现变化
  if (ref) {
    try {
      if (typeof ref.insertBreakLine === 'function') {
        // 先聚焦
        if (typeof ref.focusToStart === 'function') {
          const total = typeof ref.wordCount === 'function' ? ref.wordCount() : 0
          ref.focusToStart(Math.max(0, total))
          // 如果定位到 0 则说明 wordCount/offset 单位不匹配，退到 DOM 兜底
          const selAfter = window.getSelection()
          const engine = document.querySelector('.ne-engine') as HTMLElement | null
          if (selAfter && selAfter.anchorOffset === 0 && engine && engine.textContent && engine.textContent.length > 20) {
            // wordCount 不兼容字符偏移，走 DOM 兜底
            throw new Error('wordCount 返回 0，fallback DOM Selection')
          }
        }
        return
      }
    } catch (err) {
      // 官方路径失败时不报错，直接走兜底
    }
  }
  // 路径 2：DOM Selection 兜底——把 Range 放到 .ne-engine 最后一个文本节点末尾
  const engine = document.querySelector('.ne-engine') as HTMLElement || document.querySelector('.ProseMirror') as HTMLElement
  if (!engine) return
  engine.focus()
  const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT)
  let lastText: Node | null = null
  while (walker.nextNode()) lastText = walker.currentNode
  const range = document.createRange()
  if (lastText) {
    range.setStart(lastText, (lastText.textContent || '').length)
    range.collapse(true)
  } else {
    range.selectNodeContents(engine)
    range.collapse(false)
  }
  const sel = window.getSelection()
  if (sel) {
    sel.removeAllRanges()
    sel.addRange(range)
  }
}

// watch 日记变化 → 同步编辑器
watch(() => store.currentDiary, async (diary) => {
  // 切换日记前先落盘旧日记未保存的内容（防抖定时器还在等的话）
  flushPendingSave()
  if (diary) {
    diaryContent.value = diary.content || ''
    diaryTitleDraft.value = customTitleOf(diary.title, diary.date)
    await nextTick()
  } else {
    // 切换到没有日记的日期，清空编辑器等待输入
    diaryContent.value = ''
    diaryTitleDraft.value = ''
  }
}, {immediate: false})

onMounted(async () => {
  document.addEventListener('click', onDocClickForPopover)
  // 粘贴清理（capture 拦截）、窗口关闭兜底保存
  // 失焦保存：在编辑器容器 blur 时触发（见 bindEditorBlur）
  document.addEventListener('paste', handleEditorPaste, true)
  window.addEventListener('beforeunload', handleBeforeUnload)
  await settings.load()
  applyToolbarHide()
  applyHeadingStyle()
  await store.loadNotebooks()
  if (store.activeNotebookId) {
    await store.loadTags()
    await store.loadAllDiaries()   // diaryDates 由 computed 自动派生
    // 打开软件默认定位到今天：加载今天的日志（无则自动创建空日记）
    store.currentDate = todayStr
    await store.loadDiary()
    if (!store.currentDiary) {
      await store.ensureTodayDiary()
    }
    // 默认只展开当前编辑日期所在年/月（不全部展开）
    expandToDate(store.currentDate)
    if (store.currentDiary) {
      diaryContent.value = store.currentDiary.content || ''
      diaryTitleDraft.value = customTitleOf(store.currentDiary.title, store.currentDiary.date)
      await nextTick()
    } else {
      // 没有日记时清空编辑器内容，等待用户输入
      diaryContent.value = ''
      diaryTitleDraft.value = ''
    }
  }
})

// 切换日期（点击日历/日期树）时，自动展开到新日期所在年月并定位高亮
watch(() => store.currentDate, (date) => {
  if (!date) return
  expandToDate(date)
})

// 切换日记时，标签树自动展开当前日记所属标签组（定位到当前文档所在目录）
watch(() => store.currentDiary, (diary) => {
  const s = new Set(expandedKeys.value)
  for (const t of diary?.tags || []) s.add(`t-${t}`)
  expandedKeys.value = s
})

onUnmounted(() => {
  document.removeEventListener('click', onDocClickForPopover)
  document.removeEventListener('paste', handleEditorPaste, true)
  window.removeEventListener('beforeunload', handleBeforeUnload)
  unbindEditorBlur()
  if (saveTimer) clearTimeout(saveTimer)
  if (titleTimer) clearTimeout(titleTimer)
})
</script>

<template>
  <a-flex vertical class="h-full">
    <!-- 内容区：左栏（搜索/日历/写今天/树）+ 右栏（编辑器/状态栏） -->
    <main class="flex-1 overflow-hidden min-h-0 flex">
      <!-- 左栏 -->
      <a-flex vertical class="tree-pane gap-3"
               style="border-color: var(--border); background: var(--card);">
        <!-- 账本 Tab（固定 工作/学习/生活，位于左栏内，PRD） -->
        <div class="ledger-tabs">
          <button v-for="n in store.ledgers" :key="n.id"
                  class="ledger-tab" :class="{active: store.activeNotebookId === n.id}"
                  @click="store.selectNotebook(n.id)">
            <svg v-if="n.name === '工作'" class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>
            <svg v-else-if="n.name === '学习'" class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>
            <svg v-else class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>
            <span>{{ n.name }}</span>
          </button>
        </div>
        <!-- 搜索日志 -->
        <div class="sidebar-search">
          <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input v-model="searchQuery" placeholder="搜索日志..." class="search-input" />
          <button v-if="searchQuery" class="search-clear" @click="searchQuery = ''">×</button>
        </div>

        <!-- 搜索结果 -->
        <div v-if="searchQuery" class="search-results">
          <div v-for="d in filteredDiaries" :key="d.id" class="search-item"
               @click="store.selectDate(d.date); searchQuery = ''">
            <span class="search-date">{{ d.date }}</span>
            <span class="truncate">{{ d.title }}</span>
          </div>
          <div v-if="filteredDiaries.length === 0" class="search-empty">无匹配日志</div>
        </div>

        <!-- 月历 -->
        <div v-if="!searchQuery">
          <div class="flex items-center justify-between mb-1.5">
            <button @click="prevMonth" class="cal-nav-btn" aria-label="上一月">‹</button>
            <span class="text-[13px] font-semibold">{{ calYear }}年{{ calMonth }}月</span>
            <button @click="nextMonth" class="cal-nav-btn" aria-label="下一月"
                    :disabled="isCurrentMonth">›</button>
          </div>
          <div class="calendar-grid cal-weekdays mb-0.5" style="color: var(--muted-foreground);">
            <span v-for="wd in weekDays" :key="wd" class="py-0.5">{{ wd }}</span>
          </div>
          <div class="calendar-grid justify-items-center">
            <div v-for="i in firstDayOfWeek" :key="'e'+i"></div>
            <div v-for="d in daysInMonth" :key="d"
                 @click="onSelectDate(d)"
                 class="cal-day"
                 :class="{
                   'is-today': isToday(d),
                   'is-selected': isSelected(d) && !isToday(d),
                   'has-diary': hasDiary(d),
                   'future': isFuture(d),
                 }">
              {{ d }}
            </div>
          </div>
        </div>

        <!-- 写今天的日志 -->
        <button v-if="!searchQuery" class="write-today-btn" @click="writeToday">
          <svg class="icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          写今天的日志
        </button>

        <!-- 树模式切换：日期 / 标签 -->
        <div v-if="!searchQuery" class="tree-mode-tabs">
          <button class="tree-mode-tab" :class="{active: treeMode === 'date'}" @click="treeMode = 'date'">日期</button>
          <button class="tree-mode-tab" :class="{active: treeMode === 'tag'}" @click="treeMode = 'tag'">标签</button>
        </div>

        <!-- 日期树 / 标签树（可折叠，只显示有数据） -->
        <div v-if="!searchQuery" class="sidebar-tree">
          <template v-if="treeMode === 'date'">
            <template v-for="y in dateTree" :key="y.year">
              <div class="tree-row lvl-0" @click="toggleExpand('y-' + y.year)">
                <svg class="tree-chevron" :class="{expanded: isExpanded('y-' + y.year)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                <span class="tree-label">{{ y.year }}年</span>
                <span class="tree-count">{{ y.months.reduce((s, m) => s + m.diaries.length, 0) }}</span>
              </div>
              <template v-if="isExpanded('y-' + y.year)">
                <template v-for="m in y.months" :key="m.month">
                  <div class="tree-row lvl-1" @click="toggleExpand('m-' + y.year + '-' + m.month)">
                    <svg class="tree-chevron" :class="{expanded: isExpanded('m-' + y.year + '-' + m.month)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                    <span class="tree-label">{{ m.month }}月</span>
                    <span class="tree-count">{{ m.diaries.length }}</span>
                  </div>
                  <template v-if="isExpanded('m-' + y.year + '-' + m.month)">
                    <div v-for="d in m.diaries" :key="d.id" class="tree-row lvl-2"
                         :class="{active: store.currentDate === d.date}"
                         @click="store.selectDate(d.date)"
                         @contextmenu="openDiaryMenu(d, $event)">
                      <span class="tree-day-label">{{ dayLabel(d) }}</span>
                    </div>
                  </template>
                </template>
              </template>
            </template>
            <div v-if="dateTree.length === 0" class="tree-empty">暂无日志</div>
          </template>
          <template v-else>
            <template v-for="g in tagTree" :key="g.tag">
              <div class="tree-row lvl-0" @click="toggleExpand('t-' + g.tag)">
                <svg class="tree-chevron" :class="{expanded: isExpanded('t-' + g.tag)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                <span class="tree-label">{{ g.tag }}</span>
                <span class="tree-count">{{ g.diaries.length }}</span>
              </div>
              <template v-if="isExpanded('t-' + g.tag)">
                <div v-for="d in g.diaries" :key="d.id" class="tree-row lvl-1"
                     :class="{active: store.currentDate === d.date}"
                     @click="store.selectDate(d.date)"
                     @contextmenu="openDiaryMenu(d, $event)">
                  <span class="tree-day-label">{{ tagDiaryLabel(d) }}</span>
                </div>
              </template>
            </template>
            <div v-if="tagTree.length === 0" class="tree-empty">暂无标签</div>
          </template>
        </div>
      </a-flex>

      <!-- 右栏：编辑器 -->
      <a-flex vertical class="flex-1 overflow-hidden">
        <!-- 标题栏（与左栏账本 Tab 同高，无下划线，直接编辑实时保存） -->
        <div class="title-bar">
          <span class="title-default">{{ defaultTitleOf(store.currentDate) }}</span>
          <input v-model="diaryTitleDraft" class="title-input"
                 placeholder="(点击添加标题)" @input="onTitleInput" @keydown.enter.prevent="saveTitle" @blur="saveTitle" />
        </div>

        <div class="flex-1 overflow-hidden" style="min-width: 0; display: flex; flex-direction: column;">
          <div class="editor-layout notes-editor-layout">
            <YuqueRichText
              v-if="store.activeNotebookId"
              :key="store.currentDiary?.id || 'empty'"
              ref="editorRef"
              :value="diaryContent"
              :show-toolbar="true"
              :show-toc="false"
              :paragraph-spacing="true"
              :default-font-size="editorFontSize"
              :upload-image="handleUploadImage"
              scheme="text/html"
              @change="handleEditorChange"
              @load="handleEditorLoad"
              @error="handleEditorError"
            />
          </div>
        </div>

        <!-- 状态栏（PRD：字数 + 标签气泡 + 自动保存） -->
        <div class="status-bar">
          <div class="status-left">
            <span>已输入 {{ charCount }} 字</span>
            <div class="tag-bar-wrap">
              <div class="tag-bar" @click="showTagPopover = !showTagPopover">
                <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2z"/><circle cx="7" cy="7" r="1.5" fill="currentColor"/></svg>
                <template v-if="currentDiaryTags.length === 0">
                  <span class="tag-placeholder">（点击添加标签）</span>
                </template>
                <template v-else>
                  <span v-for="t in currentDiaryTags" :key="t" class="tag-chip">{{ t }}</span>
                </template>
              </div>
              <div v-if="showTagPopover" class="tag-popover">
                <div class="tag-popover-header">
                  <span>选择标签</span>
                  <button class="tag-manage-link" @click="showTagPopover = false; openTagManager()">管理标签</button>
                </div>
                <div class="tag-popover-section-label">点击标签打标，再次点击取消</div>
                <div class="tag-popover-body">
                  <span v-for="t in store.tags" :key="t" class="tag-toggle-chip"
                        :class="{selected: currentDiaryTags.includes(t)}"
                        @click="toggleDiaryTag(t)">{{ t }}</span>
                  <span v-if="store.tags.length === 0" class="tag-empty">暂无标签</span>
                </div>
                <div class="tag-popover-footer">
                  <input v-model="tagPopoverNew" class="tag-input" placeholder="新建标签，按回车添加" @keyup.enter="onAddTagPopover" />
                </div>
              </div>
            </div>
          </div>
          <div class="status-right">
            <span class="save-indicator" :class="{saving: saveState === 'saving'}">
              <svg v-if="saveState === 'saving'" class="icon-xs animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
              <svg v-else class="icon-xs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 6 9 17l-5-5"/></svg>
              {{ saveState === 'saving' ? '保存中…' : '已自动保存' }}
            </span>
          </div>
        </div>
      </a-flex>
    </main>

    <!-- 标签管理弹窗（PRD 日志·标签管理弹窗.html：新增/重命名/删除带引用确认） -->
    <div v-if="showTagManager" class="tag-manager-overlay" @click.self="showTagManager = false">
      <div class="tag-manager-card">
        <div class="tag-manager-header">
          <h3>标签管理</h3>
          <button class="tag-manager-close" aria-label="关闭" @click="showTagManager = false">
            <svg class="icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div class="tag-manager-body">
          <div class="tag-manager-add">
            <input v-model="tagManagerNew" class="tag-manager-new-input" placeholder="输入新标签名称"
                   @keyup.enter="onAddTagManager" />
            <button class="btn-add" @click="onAddTagManager">
              <svg class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              添加
            </button>
          </div>
          <p v-if="store.tags.length === 0" class="tag-manager-empty">当前账套暂无标签，可在上方新建。</p>
          <div v-for="t in store.tags" :key="t" class="tag-manager-row">
            <div class="tag-manager-name">
              <input type="text" :value="tagEdits[t] ?? t" aria-label="标签名称"
                     @input="tagEdits[t] = ($event.target as HTMLInputElement).value" />
            </div>
            <span class="tag-manager-count">{{ tagCounts[t] ?? 0 }} 篇</span>
            <div class="tag-manager-actions">
              <button class="btn-save" @click="onRenameTag(t)">保存</button>
              <button class="btn-delete" @click="onRequestDeleteTag(t)">删除</button>
            </div>
          </div>
        </div>
        <div v-if="pendingDeleteTag" class="tag-manager-footer">
          <div class="tag-manager-warning-title">该标签已被 {{ refsOf(pendingDeleteTag).length }} 篇日志引用，确认删除？</div>
          <ul class="tag-manager-warning-list">
            <li v-for="r in refsOf(pendingDeleteTag)" :key="r.dateStr">{{ r.title ? r.title + ' · ' : '' }}{{ r.dateStr }}</li>
          </ul>
          <div class="tag-manager-actions" style="margin-top: 8px; justify-content: flex-end;">
            <button class="btn-cancel" @click="pendingDeleteTag = null">取消</button>
            <button class="btn-confirm" @click="onConfirmDeleteTag">确认删除</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 日志节点右键菜单（删除，物理删除需确认） -->
    <Teleport to="body">
      <div v-if="contextMenu.diary" ref="contextMenuEl" class="diary-context-menu"
           :style="{left: contextMenu.x + 'px', top: contextMenu.y + 'px'}"
           @mouseleave="closeDiaryMenu">
        <div class="context-item danger" @click="requestDeleteDiary">
          <svg class="icon-md" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
          <span>删除日志</span>
        </div>
      </div>
    </Teleport>

    <!-- 删除日志确认（zhixu-modal 全局统一样式） -->
    <a-modal
      v-model:open="confirmDeleteDiaryVisible"
      title="删除日志"
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :maskClosable="true"
      @cancel="confirmDeleteDiary = null"
    >
      <div class="confirm-content">
        <div class="confirm-icon-wrap">
          <svg class="icon-lg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
        </div>
        <div>
          <p class="text-body">确定删除 <span class="confirm-warn">{{ confirmDeleteDiary?.date }}</span> 的这篇日志吗？</p>
          <p class="text-caption mt-1">删除后不可恢复。</p>
        </div>
      </div>
      <div class="modal-actions">
        <a-button @click="confirmDeleteDiary = null">取消</a-button>
        <a-button type="primary" danger @click="onConfirmDeleteDiary">确认删除</a-button>
      </div>
    </a-modal>
  </a-flex>
</template>

<style scoped>
/* ── 账本 Tab（PRD） ── */
.ledger-tabs {
  display: flex;
  gap: 0;
  margin: -16px -16px 0;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
}
.ledger-tab {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 34px;
  border-radius: var(--radius-sm) var(--radius-sm) 0 0;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--muted-foreground);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  padding: 0 8px;
  white-space: nowrap;
  transition: color 140ms ease, border-color 140ms ease, background 140ms ease;
}
.ledger-tab svg { flex-shrink: 0; }
.ledger-tab span { white-space: nowrap; flex-shrink: 0; }
.ledger-tab:hover { color: var(--ink); background: var(--muted); }
.ledger-tab.active {
  color: var(--primary);
  border-bottom-color: var(--primary);
  font-weight: 600;
}

/* ── 标题栏（与账本 Tab 同高，无下划线，直接编辑实时保存） ── */
.title-bar {
  height: 34px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  background: var(--card);
  display: flex;
  align-items: center;
  padding: 0 20px;
}
.title-default {
  flex-shrink: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
  margin-right: 10px;
  white-space: nowrap;
}
.title-input {
  width: 100%;
  border: none;
  background: transparent;
  outline: none;
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
  font-family: inherit;
}
.title-input::placeholder {
  color: var(--ink-3);
  font-weight: 400;
}
.title-input:focus {
  box-shadow: 0 0 0 1px var(--primary);
  border-radius: var(--radius-sm);
  padding: 3px 8px;
  margin: -3px -8px;
}

/* ── 搜索 ── */
.sidebar-search {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  padding: 0 8px;
  color: var(--ink-3);
  transition: border-color 140ms ease;
}
.sidebar-search:focus-within { border-color: var(--primary); }
.search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  outline: none;
  font-size: 12px;
  color: var(--ink);
}
.search-input::placeholder { color: var(--ink-3); }
.search-clear { border: none; background: transparent; color: var(--ink-3); cursor: pointer; font-size: 14px; line-height: 1; padding: 0; }
.search-results { display: flex; flex-direction: column; gap: 1px; max-height: 220px; overflow-y: auto; }
.search-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background 140ms ease;
}
.search-item:hover { background: var(--muted); color: var(--primary); }
.search-date { font-size: 10px; color: var(--ink-3); flex-shrink: 0; }
.search-empty { padding: 12px 8px; text-align: center; font-size: 12px; color: var(--ink-3); font-style: italic; }

/* ── 写今天的日志 ── */
.write-today-btn {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  background: var(--primary);
  color: var(--primary-foreground);
  border: none;
  border-radius: var(--radius-md);
  padding: 6px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: filter 140ms ease;
}
.write-today-btn:hover { filter: brightness(0.92); }

/* ── 树模式 ── */
.tree-mode-tabs { display: flex; align-items: center; gap: 4px; }
.tree-mode-tab {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 26px;
  border-radius: var(--radius-sm);
  border: none;
  background: transparent;
  color: var(--muted-foreground);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.tree-mode-tab:hover { background: var(--muted); color: var(--ink); }
.tree-mode-tab.active { background: rgba(79, 109, 247, 0.10); color: var(--primary); }
.sidebar-tree {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin: 0 -4px;
  padding: 0 4px 4px;
}
.tree-row {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding-right: 6px;
  border-radius: var(--radius-sm);
  font-size: 12px;
  color: var(--ink-2);
  cursor: pointer;
  position: relative;
  transition: background 140ms ease, color 140ms ease;
  white-space: nowrap;
  overflow: hidden;
}
.tree-row:hover { background: var(--muted); color: var(--ink); }
.tree-row.lvl-0 { padding-left: 6px; color: var(--ink); font-weight: 500; }
.tree-row.lvl-1 { padding-left: 18px; }
.tree-row.lvl-2 { padding-left: 30px; font-weight: 400; }
.tree-row.active { background: var(--muted); color: var(--primary); font-weight: 500; }
.tree-chevron {
  width: 11px;
  height: 11px;
  flex-shrink: 0;
  color: var(--ink-3);
  transition: transform 140ms ease;
}
.tree-chevron.expanded { transform: rotate(90deg); }
.tree-label { flex: 1; overflow: hidden; text-overflow: ellipsis; }
.tree-count { font-size: 10px; color: var(--ink-3); flex-shrink: 0; }
.tree-row.active .tree-count { color: var(--primary); }
.tree-day { font-size: 10px; color: var(--ink-3); flex-shrink: 0; }
.tree-day-label {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--ink-2);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tree-row.active .tree-day-label { color: var(--primary); }
.tree-empty { padding: 16px 8px; text-align: center; font-size: 12px; color: var(--ink-3); font-style: italic; }

/* ── 日历 ── */
.cal-nav-btn {
  background: transparent;
  border: none;
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  color: var(--ink-2);
  font-size: 18px;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  transition: color 140ms ease, background 140ms ease;
}
.cal-nav-btn:hover { color: var(--primary); background: var(--muted); }
.cal-nav-btn:disabled { color: var(--ink-3); opacity: 0.4; cursor: not-allowed; }
.cal-nav-btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
.cal-day {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  border-radius: 50%;
  cursor: pointer;
  position: relative;
  transition: all 0.15s;
  color: var(--foreground);
}
.cal-day:hover { background: var(--muted); }
.cal-day.is-today { background: var(--primary); color: var(--primary-foreground); font-weight: 600; }
.cal-day.is-selected { border: 2px solid var(--primary); font-weight: 600; }
.cal-day.future {
  opacity: 0.35;
  pointer-events: none;
  cursor: not-allowed;
}
.cal-day.has-diary::after {
  content: '';
  position: absolute;
  bottom: 1px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--primary);
}
.cal-day.is-today.has-diary::after { background: var(--primary-foreground); }

/* ── 编辑器 ── */
.editor-layout { position: relative; display: flex; flex-direction: column; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.editor-layout :deep(*) { min-height: 0; }
.editor-layout :deep(.ne-editor) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.editor-layout :deep(.ne-editor-box) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.editor-layout :deep(.ne-editor-wrap) { flex: 1; min-height: 0; overflow-y: auto !important; }
.editor-layout :deep(.ne-ui) {
  position: sticky !important;
  top: 0 !important;
  z-index: 100 !important;
  background: var(--card) !important;
  height: 42px !important;
  min-height: 42px !important;
  border-bottom: 1px solid var(--border) !important;
}
.editor-layout :deep(.ne-ui-toolbar) { height: 42px !important; min-height: 42px !important; padding-top: 4px !important; padding-bottom: 4px !important; overflow: hidden; }
.editor-layout :deep(.ne-ui-slash-card-select-menu),
.editor-layout :deep(.ne-ui-boundary-popover) { height: 420px !important; max-height: 420px !important; }
.editor-layout :deep(.ne-slash-overlay),
.editor-layout :deep(.ne-ui-boundary-popover) { z-index: 200 !important; }
.editor-layout :deep(img.ne-image) { border: 1px solid var(--border); box-sizing: border-box; }

/* ── 状态栏（PRD） ── */
.status-bar {
  height: 32px;
  flex-shrink: 0;
  border-top: 1px solid var(--border);
  background: var(--card);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  font-size: 12px;
  color: var(--ink-3);
}
.status-left { display: flex; align-items: center; gap: 12px; min-width: 0; }
.status-right { display: flex; align-items: center; }
.save-indicator {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--primary);
}
.save-indicator.saving { color: var(--ink-2); }
.tag-bar-wrap { position: relative; display: inline-flex; min-width: 0; }
.tag-bar {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  padding: 2px 6px;
  border-radius: var(--radius-sm);
  color: var(--ink-3);
  transition: background 140ms ease;
  max-width: 340px;
  overflow: hidden;
}
.tag-bar:hover { background: var(--muted); }
.tag-placeholder { font-size: 12px; color: var(--ink-3); font-style: italic; white-space: nowrap; }
.tag-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: var(--radius-sm);
  background: var(--muted);
  color: var(--primary);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.6;
  white-space: nowrap;
}

/* 标签气泡（PRD） */
.tag-popover {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 0;
  width: 240px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  z-index: 50;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tag-popover-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
}
.tag-popover-section-label { font-size: 11px; color: var(--ink-3); line-height: 1.3; }
.tag-popover-body { display: flex; flex-wrap: wrap; gap: 6px; min-height: 24px; max-height: 140px; overflow-y: auto; }
.tag-popover-body .tag-empty { font-size: 12px; color: var(--ink-3); font-style: italic; }
.tag-toggle-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--ink-2);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease, color 140ms ease;
}
.tag-toggle-chip:hover { border-color: var(--primary); color: var(--primary); }
.tag-toggle-chip.selected {
  background: rgba(79, 109, 247, 0.10);
  border-color: var(--primary);
  color: var(--primary);
}
.tag-popover-footer .tag-input {
  width: 100%;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 0 8px;
  font-size: 13px;
  color: var(--ink);
  outline: none;
}
.tag-popover-footer .tag-input:focus { border-color: var(--primary); }
.tag-manage-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--primary);
  background: transparent;
  border: none;
  cursor: pointer;
  padding: 2px 4px;
  border-radius: var(--radius-sm);
  transition: background 140ms ease;
}
.tag-manage-link:hover { background: var(--muted); }

/* ── 标签管理弹窗（PRD 日志·标签管理弹窗.html） ── */
.tag-manager-overlay {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.35);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 40px 24px;
}
.tag-manager-card {
  width: 480px;
  max-width: 100%;
  max-height: min(70vh, 560px);
  background: var(--card);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-3);
  display: flex;
  flex-direction: column;
}
.tag-manager-header {
  height: 52px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
}
.tag-manager-header h3 { font-size: 15px; font-weight: 600; color: var(--ink); margin: 0; }
.tag-manager-close {
  width: 28px;
  height: 28px;
  border: none;
  background: transparent;
  color: var(--ink-3);
  border-radius: var(--radius-sm);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 140ms ease, color 140ms ease;
}
.tag-manager-close:hover { background: var(--muted); color: var(--ink); }
.tag-manager-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px 16px;
  min-height: 0;
}
.tag-manager-footer {
  border-top: 1px solid var(--border);
  padding: 12px 16px;
  flex-shrink: 0;
  font-size: 12px;
  color: var(--ink-2);
}
.tag-manager-add {
  display: flex;
  gap: 8px;
  padding: 0 0 12px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--border);
}
.tag-manager-add .tag-manager-new-input {
  flex: 1;
  height: 30px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 0 8px;
  font-size: 13px;
  color: var(--ink);
  background: var(--card);
  outline: none;
  min-width: 0;
  transition: border-color 140ms ease;
}
.tag-manager-add .tag-manager-new-input:focus { border-color: var(--primary); }
.tag-manager-add .btn-add {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  flex-shrink: 0;
  padding: 0 12px;
  border-radius: var(--radius-sm);
  border: none;
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: filter 140ms ease;
}
.tag-manager-add .btn-add:hover { filter: brightness(0.92); }
.tag-manager-empty {
  color: var(--ink-3);
  font-size: 13px;
  padding: 8px 0;
}
.tag-manager-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.tag-manager-row:last-child { border-bottom: none; }
.tag-manager-name { flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0; }
.tag-manager-name input {
  flex: 1;
  min-width: 0;
  height: 28px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 0 8px;
  font-size: 13px;
  color: var(--ink);
  background: var(--card);
  outline: none;
  transition: border-color 140ms ease;
}
.tag-manager-name input:focus { border-color: var(--primary); }
.tag-manager-count { font-size: 12px; color: var(--ink-3); white-space: nowrap; }
.tag-manager-actions { display: flex; gap: 4px; }
.tag-manager-actions button {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: none;
  font-size: 12px;
  cursor: pointer;
  transition: background 140ms ease;
}
.tag-manager-actions .btn-save { background: var(--primary); color: var(--primary-foreground); }
.tag-manager-actions .btn-save:hover { filter: brightness(0.92); }
.tag-manager-actions .btn-delete { background: var(--muted); color: var(--state-error); }
.tag-manager-actions .btn-delete:hover { background: var(--border); }
.tag-manager-actions .btn-confirm { background: var(--state-error); color: var(--state-error-foreground); }
.tag-manager-actions .btn-confirm:hover { filter: brightness(0.92); }
.tag-manager-actions .btn-cancel { background: var(--muted); color: var(--ink-2); }
.tag-manager-warning-title { font-weight: 600; color: var(--state-error); margin-bottom: 4px; }
.tag-manager-warning-list { margin: 0; padding-left: 16px; }
.tag-manager-warning-list li { margin-bottom: 2px; }

/* ── 日志节点右键菜单 ── */
.diary-context-menu {
  position: fixed;
  z-index: 2000;
  min-width: 160px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 6px;
}
.context-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.context-item:hover { background: var(--muted); color: var(--ink); }
.context-item.danger { color: var(--state-error); }
.context-item.danger:hover { background: rgba(220, 38, 38, 0.08); }
</style>

<style>
/* 日志编辑器滚动链(非 scoped:组件内部 DOM 无 scoped 属性) */
.notes-editor-layout > div,
.notes-editor-layout > div > div {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>
