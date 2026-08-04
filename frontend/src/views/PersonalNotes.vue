<script lang="ts" setup>
import { onMounted, ref, computed, watch, nextTick, onUnmounted } from 'vue'
import { useNotesStore } from '../stores/notes'
import { useSettingsStore } from '../stores/settings'
import { toolbarOptions } from '../config/settings-schema'
import { YuqueRichText } from 'yuque-editor-core/vue'
import type { YuqueEditorRef, UploadResult } from 'yuque-editor-core/editor'

const store = useNotesStore()
const settings = useSettingsStore()

const editorRef = ref<YuqueEditorRef | null>(null)

// UI state
const renamingNotebook = ref<string | null>(null)
const renameValue = ref('')
const showNewNotebook = ref(false)
const newNotebookName = ref('')
const showClosedDropdown = ref(false)
const newTagName = ref('')
const editingTitle = ref(false)
const diaryTitleDraft = ref('')

// 判断日记标题是否为默认自动生成的格式
function isDefaultTitle(title: string | undefined, dateStr: string): boolean {
  if (!title || !dateStr) return false
  const defaultTitle = new Date(dateStr + 'T00:00:00').toLocaleDateString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).replace(/\//g, '年').replace(/月/, '').trim() + '日随记'
  return title === defaultTitle
}

// 编辑器内容
const diaryContent = ref('')
let saveTimer: ReturnType<typeof setTimeout> | null = null

/** 编辑器内容变化：防抖保存到当前日记 */
function handleEditorChange(value: string) {
  diaryContent.value = value
  if (!store.currentDiary) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    store.updateDiaryField('content', value)
  }, 800)
}

/** 按日志设置生成隐藏工具栏按钮的 CSS 规则（与知识模块隔离，独立设置键 diary.toolbarHidden） */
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

/** 日志 slash 弹窗组件过滤（独立设置键 diary.slashHidden） */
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
        .map((g: any) => ({
          ...g,
          items: (g.items || []).filter((it: any) => !hidden.has(it?.name)),
        }))
        .filter((g: any) => (g.items || []).length > 0),
    }
  }
}

/** slash 弹窗定位修正（与知识模块一致：引擎按 body 滚动计算，需补偿内部滚动容器） */
let slashPosObserver: MutationObserver | null = null
function fixSlashPopupPosition() {
  const pop = document.querySelector<HTMLElement>('.ne-ui-boundary-popover')
  if (!pop) return
  const overlay = pop.offsetParent
  if (!overlay) return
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
  const toolbar = document.querySelector<HTMLElement>('.ne-ui')
  const toolbarBottom = toolbar ? toolbar.getBoundingClientRect().bottom : 0
  const spaceAbove = caretY - toolbarBottom - 8
  const newTop = spaceAbove >= popH
    ? caretY - popH - 8 - overlayY
    : caretY + 8 - overlayY
  pop.style.top = `${newTop}px`
}

function bindSlashPopupFix() {
  slashPosObserver = new MutationObserver(() => {
    if (document.querySelector('.ne-ui-boundary-popover')) {
      requestAnimationFrame(fixSlashPopupPosition)
    }
  })
  slashPosObserver.observe(document.body, { childList: true, subtree: true })
}

function handleEditorLoad() {
  // 应用 slash 组件过滤（onLoad 时引擎实例可能未就绪，延迟设置）
  setTimeout(() => {
    applySlashFilter()
  }, 500)
  bindSlashPopupFix()
}

function handleEditorError(error: Error) {
  console.error('[YuqueEditor] Error:', error)
}

/** 图片上传回调 - 压缩图片后以 base64 内嵌（与知识模块一致） */
async function handleUploadImage(params: {
  type: 'url' | 'file' | 'base64'
  data: string | File
}): Promise<{ url: string; size: number; filename?: string }> {
  try {
    let sourceImage: HTMLImageElement
    let mimeType = 'image/png'
    let originalSize = 0

    if (params.type === 'url') {
      return { url: params.data as string, size: 0 }
    }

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
      dataUrl = params.data as string
      originalSize = Math.round((dataUrl.length - 22) * 3 / 4)
      if (dataUrl.startsWith('data:image/')) {
        const end = dataUrl.indexOf(';')
        if (end > 0) {
          mimeType = dataUrl.substring(5, end)
        }
      }
    }

    if (originalSize < 500 * 1024) {
      return { url: dataUrl, size: originalSize }
    }

    sourceImage = await loadImage(dataUrl)
    const MAX_WIDTH = 1920
    const QUALITY = 0.8
    let targetWidth = sourceImage.naturalWidth
    let targetHeight = sourceImage.naturalHeight
    if (targetWidth > MAX_WIDTH) {
      targetHeight = Math.round(targetHeight * (MAX_WIDTH / targetWidth))
      targetWidth = MAX_WIDTH
    }
    const canvas = document.createElement('canvas')
    canvas.width = targetWidth
    canvas.height = targetHeight
    const ctx = canvas.getContext('2d')!
    const outputFormat = mimeType === 'image/png' ? 'image/png' : 'image/jpeg'
    if (outputFormat === 'image/jpeg') {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, targetWidth, targetHeight)
    }
    ctx.drawImage(sourceImage, 0, 0, targetWidth, targetHeight)
    const compressedUrl = canvas.toDataURL(outputFormat, outputFormat === 'image/jpeg' ? QUALITY : undefined)
    const compressedSize = Math.round((compressedUrl.length - 22) * 3 / 4)
    return { url: compressedUrl, size: compressedSize }
  } catch (e) {
    console.error('[UploadImage] 压缩失败，使用原图:', e)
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

// Calendar helpers
const today = new Date()
const calYear = ref(today.getFullYear())
const calMonth = ref(today.getMonth() + 1)
const daysInMonth = computed(() => new Date(calYear.value, calMonth.value, 0).getDate())
const firstDayOfWeek = computed(() => {
  const d = new Date(calYear.value, calMonth.value - 1, 1)
  return d.getDay() === 0 ? 6 : d.getDay() - 1 // Monday=0
})

function prevMonth() {
  if (calMonth.value === 1) { calMonth.value = 12; calYear.value-- }
  else calMonth.value--
}
function nextMonth() {
  if (calMonth.value === 12) { calMonth.value = 1; calYear.value++ }
  else calMonth.value++
}

function isToday(d: number) {
  const dd = `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return dd === today.toISOString().slice(0, 10)
}
function isSelected(d: number) {
  return `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}` === store.currentDate
}
function hasDiary(d: number) {
  const dd = `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  return store.diaryDates.includes(dd)
}
function onSelectDate(d: number) {
  const dateStr = `${calYear.value}-${String(calMonth.value).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  store.selectDate(dateStr)
}

const weekDays = ['一', '二', '三', '四', '五', '六', '日']

// Watch diary changes to update editor content
watch(() => store.currentDiary, async (diary) => {
  if (diary) {
    diaryContent.value = diary.content || ''
    await nextTick()
  }
}, {immediate: false})

onMounted(async () => {
  await settings.load()
  applyToolbarHide()
  await store.loadNotebooks()
  if (store.activeNotebookId) {
    await store.loadDiaryDates()
    await store.loadDiary()
    await store.loadTags()
    // Sync editor content
    if (store.currentDiary) {
      diaryContent.value = store.currentDiary.content || ''
      await nextTick()
    }
  }
})

onUnmounted(() => {
  slashPosObserver?.disconnect()
  slashPosObserver = null
  if (saveTimer) clearTimeout(saveTimer)
})

async function onCreateNotebook() {
  if (!newNotebookName.value.trim()) return
  await store.addNotebook(newNotebookName.value.trim())
  newNotebookName.value = ''
  showNewNotebook.value = false
}

function startRename(n: any) {
  renamingNotebook.value = n.id
  renameValue.value = n.name
}
async function confirmRename(id: string) {
  const n = store.notebooks.find(x => x.id === id)
  if (renameValue.value.trim() && renameValue.value.trim() !== n?.name) {
    await store.renameNotebook(id, renameValue.value.trim())
  }
  renamingNotebook.value = null
}

async function onAddTag() {
  if (!newTagName.value.trim()) return
  await store.addTag(newTagName.value.trim())
  newTagName.value = ''
}

function startTitleEdit() {
  if (store.currentDiary) {
    diaryTitleDraft.value = store.currentDiary.title
    editingTitle.value = true
  }
}
async function saveTitle() {
  if (diaryTitleDraft.value.trim()) {
    await store.updateDiaryField('title', diaryTitleDraft.value.trim())
  }
  editingTitle.value = false
}

// 单笔记标签切换
async function toggleDiaryTag(tag: string) {
  if (!store.currentDiary) return
  const current = store.currentDiary.tags || []
  const updated = current.includes(tag) ? current.filter((t: string) => t !== tag) : [...current, tag]
  await store.updateDiaryField('tags', updated)
  store.currentDiary.tags = updated
}
</script>

<template>
  <div class="flex flex-col h-full">
    <!-- 模块工具栏 -->
    <header class="h-11 flex items-center px-5 shrink-0 gap-2"
            style="background: var(--card); border-bottom: 1px solid var(--border);">
      <!-- Notebook tabs -->
      <div class="flex items-center gap-1">
        <a-tabs v-model:activeKey="store.activeNotebookId" @change="store.selectNotebook" size="small" type="card">
          <a-tab-pane v-for="n in store.openNotebooks" :key="n.id">
            <template #tab>
              <div @dblclick="startRename(n)">{{ n.name }}</div>
            </template>
          </a-tab-pane>
        </a-tabs>
        <div class="w-px h-5 mx-1" style="background: var(--border);"></div>
        <!-- Closed notebooks -->
        <a-tag v-if="store.closedNotebooks.length > 0" class="text-[12px]" style="color: var(--muted-foreground);">已关闭 {{ store.closedNotebooks.length }} 本</a-tag>
      </div>
      <div class="flex-1"></div>
      <!-- New notebook + view switch -->
      <div class="flex items-center gap-2">
        <a-button ghost @click="showNewNotebook = true">
          <template #icon>
            <svg class="w-[13px] h-[13px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          </template>
          新建笔记本
        </a-button>
        <!-- View switch -->
        <div class="flex items-center gap-2">
          <a-button ghost :type="store.viewMode === 'calendar' ? 'primary' : 'default'" @click="store.setViewMode('calendar')" size="small">
            <template #icon>
              <svg class="w-[14px] h-[14px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
            </template>
            日历
          </a-button>
          <a-button ghost :type="store.viewMode === 'tag' ? 'primary' : 'default'" @click="store.setViewMode('tag')" size="small">
            <template #icon>
              <svg class="w-[14px] h-[14px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2z"/><circle cx="7" cy="7" r="1.5" fill="currentColor"/></svg>
            </template>
            标签
          </a-button>
        </div>
      </div>
    </header>

    <!-- 内容区 -->
    <main class="flex-1 overflow-hidden min-h-0">
      <!-- ═══ 日历视图 ═══ -->
      <div v-if="store.viewMode === 'calendar'" class="flex h-full">
        <!-- 左面板: 月历 + 标签 -->
        <div class="w-[220px] shrink-0 border-r p-4 flex flex-col gap-4 overflow-y-auto"
             style="border-color: var(--border); background: var(--card);">
          <!-- Mini Calendar -->
          <div>
            <div class="flex items-center justify-between mb-3">
              <button @click="prevMonth" class="p-1 rounded-[var(--radius-sm)] transition-colors" style="color: var(--muted-foreground);">‹</button>
              <span class="text-h3 text-[15px]">{{ calYear }}年{{ calMonth }}月</span>
              <button @click="nextMonth" class="p-1 rounded-[var(--radius-sm)] transition-colors" style="color: var(--muted-foreground);">›</button>
            </div>
            <div class="grid grid-cols-7 gap-0 text-center text-[11px] font-medium mb-1" style="color: var(--muted-foreground);">
              <span v-for="wd in weekDays" :key="wd" class="py-1">{{ wd }}</span>
            </div>
            <div class="grid grid-cols-7 gap-0 justify-items-center">
              <!-- Empty cells for first week offset -->
              <div v-for="i in firstDayOfWeek" :key="'e'+i"></div>
              <!-- Day cells -->
              <div v-for="d in daysInMonth" :key="d"
                   @click="onSelectDate(d)"
                   class="cal-day"
                   :class="{
                     'is-today': isToday(d),
                     'is-selected': isSelected(d) && !isToday(d),
                     'has-diary': hasDiary(d),
                   }">
                {{ d }}
              </div>
            </div>
          </div>
          <div class="border-t" style="border-color: var(--border);"></div>
          <!-- Tags -->
          <div>
            <p class="text-caption font-medium mb-2">当前标签</p>
            <div class="flex flex-wrap gap-1.5 mb-2">
              <span v-for="t in store.tags" :key="t"
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-full)] text-[11px] font-medium"
                    style="background: var(--color-primary-100); color: var(--primary);">
                {{ t }}
                <svg @click="store.removeTag(t)" class="w-3 h-3 cursor-pointer opacity-60 hover:opacity-100" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </span>
            </div>
            <div>
              <input v-model="newTagName" placeholder="+ 添加标签"
                     class="w-full px-2 py-1 text-[11px] rounded-[var(--radius-sm)] outline-none transition-colors"
                     style="border: 1px solid transparent; background: var(--muted); color: var(--foreground);"
                     @focus="($event.target as HTMLInputElement).style.borderColor = 'var(--primary)'; ($event.target as HTMLInputElement).style.background = 'var(--background)'"
                     @blur="($event.target as HTMLInputElement).style.borderColor = 'transparent'; ($event.target as HTMLInputElement).style.background = 'var(--muted)'"
                     @keyup.enter="onAddTag" />
            </div>
            <p class="text-caption mt-2">标签仅在本笔记本内有效</p>
          </div>
        </div>
        <!-- 右面板: 日记编辑器 -->
        <div class="flex-1 flex flex-col overflow-hidden">
          <!-- 日记标题 -->
          <div class="px-6 pt-5 pb-2 shrink-0" style="background: var(--muted); border-bottom: 1px solid var(--border);">
            <div v-if="!editingTitle" class="flex items-center gap-2 group cursor-pointer" @click="startTitleEdit">
              <h2 class="text-h2">{{ store.currentDiary?.title || '' }}</h2>
              <svg class="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" style="color: var(--muted-foreground);" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
            </div>
            <div v-else>
              <input v-model="diaryTitleDraft" @keyup.enter="saveTitle" @blur="saveTitle"
                     class="text-h2 w-full bg-transparent outline-none border-b-2" style="border-color: var(--primary); color: var(--foreground);" autofocus />
            </div>
            <p v-if="!editingTitle && isDefaultTitle(store.currentDiary?.title, store.currentDate)" class="text-caption text-[11px]">点击标题可自定义</p>
          </div>
          <!-- 日记编辑器（与知识模块同引擎：自带顶部工具栏与 slash 快捷插入） -->
          <div class="flex-1 overflow-hidden" style="min-width: 0;">
            <div class="editor-layout h-full">
              <YuqueRichText
                v-if="store.currentDiary"
                :key="store.currentDiary.id"
                ref="editorRef"
                :value="diaryContent"
                :show-toolbar="true"
                :show-toc="false"
                :paragraph-spacing="true"
                :upload-image="handleUploadImage"
                scheme="text/html"
                @change="handleEditorChange"
                @load="handleEditorLoad"
                @error="handleEditorError"
              />
            </div>
          </div>
          <!-- Tags selector -->
          <div class="px-6 py-3 shrink-0 border-t" style="border-color: var(--border); background: var(--card);">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="text-caption text-[11px] font-medium" style="color: var(--muted-foreground);">标签</span>
              <template v-if="store.tags.length > 0">
                <span v-for="t in store.tags" :key="t"
                      @click="toggleDiaryTag(t)"
                      class="px-2 py-1 text-[11px] rounded-[var(--radius-sm)] cursor-pointer transition-all"
                      :style="(store.currentDiary?.tags || []).includes(t)
                        ? 'background: var(--primary); color: #fff;'
                        : 'background: var(--muted); color: var(--muted-foreground); border: 1px solid var(--border);'">
                  {{ t }}
                </span>
              </template>
              <span v-else class="text-caption text-[11px]" style="color: var(--muted-foreground);">暂无标签</span>
            </div>
          </div>
        </div>
      </div>

      <!-- ═══ 标签视图 ═══ -->
      <div v-if="store.viewMode === 'tag'" class="flex h-full">
        <!-- 左面板: 标签列表 -->
        <div class="w-[220px] shrink-0 border-r p-4 flex flex-col gap-3 overflow-y-auto"
             style="border-color: var(--border); background: var(--card);">
          <div class="flex items-center justify-between">
            <span class="text-caption font-medium">标签 ({{ store.tags.length }})</span>
          </div>
          <button v-for="t in store.tags" :key="t"
                  @click="store.selectTag(t)"
                  class="flex items-center gap-2 px-3 py-2 rounded-[var(--radius-md)] text-sm transition-colors w-full text-left"
                  :class="store.selectedTag === t
                    ? 'bg-[var(--color-primary-50)] text-[var(--primary)]'
                    : 'hover:bg-[var(--muted)]'">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2z"/></svg>
            <span>{{ t }}</span>
          </button>
          <div class="flex gap-1">
            <input v-model="newTagName" placeholder="+ 新建标签"
                   class="flex-1 px-2 py-1 text-[12px] rounded-[var(--radius-sm)] outline-none"
                   style="border: 1px solid var(--border); background: var(--background); color: var(--foreground);"
                   @keyup.enter="onAddTag" />
          </div>
          <p class="text-caption">标签仅在本笔记本内有效</p>
        </div>
        <!-- 右面板: 日记列表 -->
        <div class="flex-1 overflow-y-auto p-5">
          <h3 class="text-h3 mb-1" v-if="store.selectedTag">{{ store.selectedTag }}</h3>
          <p class="text-caption mb-4" v-if="store.selectedTag">{{ store.tagDiaries.length }} 条日记</p>
          <div v-if="!store.selectedTag" class="flex items-center justify-center py-20" style="color: var(--muted-foreground);">
            <p class="text-caption">请选择一个标签</p>
          </div>
          <div v-for="diary in store.tagDiaries" :key="diary.id"
               class="py-3 border-b cursor-pointer transition-colors hover:bg-[var(--muted)] -mx-5 px-5"
               style="border-color: var(--border);"
               @click="store.selectDate(diary.date); store.setViewMode('calendar')">
            <p class="text-caption">{{ diary.date }}</p>
            <p class="text-h3 mt-0.5">{{ diary.title }}</p>
            <div class="flex items-center gap-2 mt-0.5">
              <span v-if="diary.weather" class="text-[12px]">{{ {'sunny':'☀️','cloudy':'☁️','rainy':'🌧️'}[diary.weather] || '' }}</span>
              <span v-if="diary.mood" class="text-[12px]">{{ {'happy':'😊','calm':'😐','sad':'😔'}[diary.mood] || '' }}</span>
            </div>
            <div class="text-caption mt-1 line-clamp-2" v-html="diary.content?.replace(/<[^>]+>/g,'').slice(0,150)"></div>
            <div class="flex gap-1 mt-1 flex-wrap">
              <span v-for="t in diary.tags" :key="t" class="inline-block px-2 py-0.5 rounded-[var(--radius-full)] text-[10px] font-medium"
                    style="background: var(--color-primary-100); color: var(--primary);">{{ t }}</span>
            </div>
          </div>
        </div>
      </div>
    </main>

    <!-- 新建笔记本弹窗 -->
    <a-modal v-model:open="showNewNotebook" title="新建笔记本" :footer="null">
      <a-input v-model:value="newNotebookName" placeholder="输入笔记本名称" @keyup.enter="onCreateNotebook" />
      <div class="flex justify-end gap-2 mt-4">
        <a-button @click="showNewNotebook = false">取消</a-button>
        <a-button type="primary" @click="onCreateNotebook">创建</a-button>
      </div>
    </a-modal>
  </div>
</template>

<style scoped>
.cal-day {
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  border-radius: 50%;
  cursor: pointer;
  position: relative;
  transition: all 0.15s;
  color: var(--foreground);
}
.cal-day:hover {
  background: var(--muted);
}
.cal-day.is-today {
  background: var(--primary);
  color: #fff;
  font-weight: 600;
}
.cal-day.is-selected {
  border: 2px solid var(--primary);
  font-weight: 600;
}
.cal-day.has-diary::after {
  content: '';
  position: absolute;
  bottom: 2px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--color-primary-400);
}
.cal-day.is-today.has-diary::after {
  background: #fff;
}

/* 编辑器布局：引擎内部滚动，工具栏吸顶 */
.editor-layout {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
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
}
.editor-layout :deep(.ne-ui) {
  position: sticky !important;
  top: 0 !important;
  z-index: 100 !important;
  background: #fff !important;
  height: 42px !important;
  min-height: 42px !important;
  border-bottom: 1px solid #e1e4e8 !important;
}
.editor-layout :deep(.ne-ui-toolbar) {
  height: 42px !important;
  min-height: 42px !important;
  padding-top: 4px !important;
  padding-bottom: 4px !important;
}
/* slash 面板：收敛高度 + 层级高于工具栏 */
.editor-layout :deep(.ne-ui-slash-card-select-menu),
.editor-layout :deep(.ne-ui-boundary-popover) {
  height: 420px !important;
  max-height: 420px !important;
}
.editor-layout :deep(.ne-slash-overlay),
.editor-layout :deep(.ne-ui-boundary-popover) {
  z-index: 200 !important;
}
/* 图片默认边框（与表格边框一致） */
.editor-layout :deep(img.ne-image) {
  border: 1px solid #E7E9E8;
  box-sizing: border-box;
}
</style>
