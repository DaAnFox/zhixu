<script lang="ts" setup>
import {onMounted, ref, computed, watch, nextTick} from 'vue'
import {useNotesStore} from '../stores/notes'
import { SpeedTiptapEditor } from 'speed-tiptap-editor'

const store = useNotesStore()

const editorRef = ref<InstanceType<typeof SpeedTiptapEditor> | null>(null)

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
let saving = false

function onContentUpdate(val: string) {
  diaryContent.value = val
  if (!saving && store.currentDiary && val && val !== '<p></p>') {
    store.updateDiaryField('content', val)
  }
}

// 截图粘贴支持：监听编辑器 DOM 的 paste 事件，将剪贴板图片转为 base64 插入
onMounted(() => {
  nextTick(() => {
    const el = document.querySelector('.speed-tiptap-editor .ProseMirror') as HTMLElement
    if (!el) return
    el.addEventListener('paste', (e: ClipboardEvent) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          e.preventDefault()
          const file = item.getAsFile()
          if (!file) return
          const reader = new FileReader()
          reader.onload = () => {
            const base64 = reader.result as string
            const editor = (editorRef.value as any)?.editor
            if (editor) {
              editor.chain().focus().setImage({ src: base64 }).run()
            }
          }
          reader.readAsDataURL(file)
          return
        }
      }
    })
  })
})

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
    saving = true
    diaryContent.value = diary.content || ''
    await nextTick()
    saving = false
  }
}, {immediate: false})

onMounted(async () => {
  await store.loadNotebooks()
  if (store.activeNotebookId) {
    await store.loadDiaryDates()
    await store.loadDiary()
    await store.loadTags()
    // Sync editor content
    if (store.currentDiary) {
      saving = true
      diaryContent.value = store.currentDiary.content || ''
      await nextTick()
      saving = false
    }
  }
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
          <!-- Editor content (SmoEditor) -->
          <div class="flex-1 overflow-y-auto px-6 py-4" style="min-width: 0;">
            <SpeedTiptapEditor ref="editorRef" preset="lite" v-model:content="diaryContent" @update:content="onContentUpdate"
                       :exclude-keys="['undo', 'redo', 'fontSize', 'file', 'taskList', 'emoji']"
                       :text-bubble-menu="{ items: ['bold', 'italic', 'underline', 'strike', 'fontSize', 'textColor', 'backgroundColor'] }"
                       placeholder="记录今天的内容..." />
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

/* SmoEditor 样式由其 CSS 文件自动管理 */
/* 编辑器工具栏换行 — 针对 ant-design 组件 */
:deep(.ant-space) { flex-wrap: wrap !important; }
:deep(.ant-space .ant-space-item) { flex-shrink: 0; }
</style>
