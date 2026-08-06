<script lang="ts" setup>
import {onMounted, onUnmounted, ref, computed, watch, nextTick} from 'vue'
import {useProjectStore} from '../stores/project'
import type {data} from '../../wailsjs/go/models'

const store = useProjectStore()

// ── 状态/优先级配置（PRD 语义色） ──
const priorityCfg: Record<string, {label: string, color: string}> = {
  high:   {label: '高', color: 'high'},
  medium: {label: '中', color: 'medium'},
  low:    {label: '低', color: 'low'},
}
const statusCfg: Record<string, {label: string, bg: string, color: string}> = {
  todo:      {label: '待办', bg: 'var(--muted)', color: 'var(--muted-foreground)'},
  done:      {label: '已完成', bg: 'rgba(22,163,74,0.10)', color: '#16A34A'},
  paused:    {label: '暂停中', bg: 'rgba(217,119,6,0.10)', color: '#D97706'},
  abandoned: {label: '已放弃', bg: 'rgba(220,38,38,0.08)', color: '#DC2626'},
}

const VIEW_LABELS: Record<string, string> = {
  today: '今天', week: '最近7天', inbox: '收集箱',
  completed: '已完成', abandoned: '已放弃', paused: '暂停中',
}

const openProjects = computed(() => store.projects.filter(p => p.status !== 'closed'))
const closedProjects = computed(() => store.projects.filter(p => p.status === 'closed'))

const headerTitle = computed(() => {
  if (store.view === 'project') return store.activeProject?.name || ''
  return VIEW_LABELS[store.view] || ''
})

/** 是否允许快速添加任务（PRD：已放弃/暂停中列表不可添加） */
const canAddTask = computed(() => ['project', 'today', 'week', 'inbox'].includes(store.view))

// ── 搜索 ──
const searchInput = ref('')
function onSearch() {
  store.setSearch(searchInput.value)
}

// ── 排序（PRD 下拉） ──
const sortField = ref<string>('dueDate')
const sortAsc = ref(true)
const sortMenuOpen = ref(false)
const sortOptions = [
  {key: 'dueDate', label: '截止日期'},
  {key: 'priority', label: '优先级'},
  {key: 'createdAt', label: '创建时间'},
  {key: 'name', label: '任务名称'},
]
const sortedTasks = computed(() => {
  const list = [...store.filteredTasks]
  const dir = sortAsc.value ? 1 : -1
  const field = sortField.value
  list.sort((a, b) => {
    let va: any, vb: any
    const ta = a as any, tb = b as any
    if (field === 'createdAt' || field === 'dueDate') {
      va = ta[field] ? new Date(ta[field]).getTime() : 0
      vb = tb[field] ? new Date(tb[field]).getTime() : 0
    } else if (field === 'priority') {
      const o: any = {high: 2, medium: 1, low: 0}
      va = o[ta.priority] ?? 0
      vb = o[tb.priority] ?? 0
    } else {
      va = String(ta[field] || '').toLowerCase()
      vb = String(tb[field] || '').toLowerCase()
    }
    if (va < vb) return -dir
    if (va > vb) return dir
    return 0
  })
  return list
})
function onSortOption(field: string) {
  if (sortField.value === field) sortAsc.value = !sortAsc.value
  else { sortField.value = field; sortAsc.value = true }
  sortMenuOpen.value = false
}

// ── 日期标签（PRD：今天/明天/昨天/8月10日 周一，逾期红色） ──
function formatDateLabel(str?: string | null): string {
  if (!str) return '无日期'
  const d = new Date(str + 'T00:00:00')
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000)
  if (diff === 0) return '今天'
  if (diff === 1) return '明天'
  if (diff === -1) return '昨天'
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekdays[d.getDay()]}`
}
function isOverdue(t: data.Task): boolean {
  if (!t.dueDate || t.status !== 'todo') return false
  const today = new Date(); today.setHours(0, 0, 0, 0)
  return new Date(t.dueDate + 'T00:00:00').getTime() < today.getTime()
}
function formatDateTime(iso?: string): string {
  if (!iso) return '-'
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
function projectNameOf(t: data.Task): string {
  return store.projects.find(p => p.id === t.projectId)?.name || ''
}

// ── 快速添加任务 ──
const quickAddName = ref('')
async function quickAdd() {
  if (!quickAddName.value.trim()) return
  await store.addTask(quickAddName.value.trim())
  quickAddName.value = ''
}

// ── 任务勾选（已完成置灰；已放弃/暂停中不可直接完成） ──
function canToggle(t: data.Task): boolean {
  if (store.view === 'paused' || store.view === 'abandoned') return false
  return true
}
async function toggleDone(t: data.Task) {
  if (!canToggle(t)) return
  await store.updateTaskField(t.id, 'status', t.status === 'done' ? 'todo' : 'done')
}

// ── 任务操作浮窗（PRD：暂停/放弃/删除；暂停·放弃状态可恢复待办） ──
const actionMenu = ref<{x: number, y: number, task: data.Task | null}>({x: 0, y: 0, task: null})
const actionMenuTask = computed(() => actionMenu.value.task)
function openActionMenu(task: data.Task, e: MouseEvent) {
  const btn = e.currentTarget as HTMLElement
  const rect = btn.getBoundingClientRect()
  const menuWidth = 200
  const menuHeight = 150
  let left = rect.right - menuWidth
  let top = rect.bottom + 4
  if (top + menuHeight > window.innerHeight) top = rect.top - menuHeight - 4
  if (left < 8) left = 8
  actionMenu.value = {x: left, y: top, task}
}
function closeActionMenu() {
  actionMenu.value.task = null
}
async function executeAction(action: string) {
  const t = actionMenu.value.task
  if (!t) return
  if (action === 'pause') await store.updateTaskField(t.id, 'status', 'paused')
  else if (action === 'abandon') await store.updateTaskField(t.id, 'status', 'abandoned')
  else if (action === 'resume') await store.updateTaskField(t.id, 'status', 'todo')
  else if (action === 'delete') confirmDeleteTask.value = t
  closeActionMenu()
}

// ── 删除确认（任务 / 项目，PRD 带警告与列表预览） ──
const confirmDeleteTask = ref<data.Task | null>(null)
const confirmDeleteTaskVisible = computed({
  get: () => confirmDeleteTask.value !== null,
  set: (v: boolean) => { if (!v) confirmDeleteTask.value = null },
})
async function onDeleteTask() {
  if (!confirmDeleteTask.value) return
  await store.removeTask(confirmDeleteTask.value.id)
  confirmDeleteTask.value = null
}

const confirmDeleteProject = ref<data.Project | null>(null)
const confirmDeleteProjectVisible = computed({
  get: () => confirmDeleteProject.value !== null,
  set: (v: boolean) => { if (!v) confirmDeleteProject.value = null },
})
const deleteProjectTasks = computed(() => {
  if (!confirmDeleteProject.value) return []
  return store.allTasks.filter(t => t.projectId === confirmDeleteProject.value!.id)
})
async function onDeleteProject() {
  if (!confirmDeleteProject.value) return
  await store.removeProject(confirmDeleteProject.value.id)
  confirmDeleteProject.value = null
}

// ── 项目管理弹窗（PRD：新建 + 关闭/重启/删除） ──
const showProjectManager = ref(false)
const pmNewName = ref('')
async function onCreateProject() {
  if (!pmNewName.value.trim()) return
  await store.addProject(pmNewName.value.trim())
  pmNewName.value = ''
}
async function onCloseProject(p: data.Project) {
  await store.updateProjectStatus(p.id, 'closed')
}
async function onReopenProject(p: data.Project) {
  await store.updateProjectStatus(p.id, 'active')
}

// ── 项目右键菜单（PRD：重命名/关闭/删除） ──
const projectMenu = ref<{x: number, y: number, project: data.Project | null}>({x: 0, y: 0, project: null})
const projectMenuProject = computed(() => projectMenu.value.project)
const projectMenuRef = ref<HTMLElement | null>(null)
function openProjectMenu(p: data.Project, e: MouseEvent) {
  e.preventDefault()
  closeActionMenu()
  const menuWidth = 160
  const menuHeight = 136
  let left = e.clientX
  let top = e.clientY
  if (left + menuWidth > window.innerWidth) left = window.innerWidth - menuWidth - 8
  if (top + menuHeight > window.innerHeight) top = window.innerHeight - menuHeight - 8
  if (left < 8) left = 8
  if (top < 8) top = 8
  projectMenu.value = {x: left, y: top, project: p}
}
function closeProjectMenu() {
  projectMenu.value.project = null
}
function executeProjectAction(action: string) {
  const p = projectMenu.value.project
  if (!p) return
  if (action === 'rename') {
    renameTarget.value = p
    renameName.value = p.name
  } else if (action === 'close') {
    confirmCloseProject.value = p
  } else if (action === 'delete') {
    confirmDeleteProject.value = p
  }
  closeProjectMenu()
}

// ── 重命名项目弹窗（PRD） ──
const renameTarget = ref<data.Project | null>(null)
const renameName = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)
const renameVisible = computed({
  get: () => renameTarget.value !== null,
  set: (v: boolean) => { if (!v) renameTarget.value = null },
})
async function onRenameProject() {
  if (!renameTarget.value) return
  const name = renameName.value.trim()
  if (!name) return
  await store.renameProject(renameTarget.value.id, name)
  renameTarget.value = null
}
watch(renameVisible, async (v) => {
  if (!v) return
  await nextTick()
  renameInputRef.value?.focus()
  renameInputRef.value?.select()
})

// ── 关闭项目确认弹窗（PRD：数据保留，移入已关闭） ──
const confirmCloseProject = ref<data.Project | null>(null)
const confirmCloseVisible = computed({
  get: () => confirmCloseProject.value !== null,
  set: (v: boolean) => { if (!v) confirmCloseProject.value = null },
})
async function onConfirmCloseProject() {
  if (!confirmCloseProject.value) return
  await store.updateProjectStatus(confirmCloseProject.value.id, 'closed')
  confirmCloseProject.value = null
}

// ── 详情抽屉（PRD 字段：名称/描述/状态/优先级/负责人/截止日期/创建·更新时间/跟进） ──
const followUpText = ref('')
const titleInput = ref<HTMLInputElement | null>(null)

/** 标题内联编辑：input 实时同步本地，失焦/回车持久化 */
function onTitleInput(e: Event) {
  const t = store.activeTask
  if (!t) return
  t.name = (e.target as HTMLInputElement).value
}
async function onTitleCommit() {
  const t = store.activeTask
  if (!t) return
  const name = t.name.trim()
  if (!name) t.name = '未命名任务'
  await store.updateTaskField(t.id, 'name', t.name)
}

// ── 截止日期：自定义日历选择器（PRD 交互原型） ──
const duePickerRef = ref<HTMLElement | null>(null)
const duePickerOpen = ref(false)
const dueViewDate = ref(new Date())

const selectedDueDate = computed<Date | null>(() => {
  const due = store.activeTask?.dueDate
  if (!due) return null
  const [y, m, d] = due.split('-').map(Number)
  return new Date(y, m - 1, d)
})

function fmtDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function isSameDay(a: Date | null, b: Date | null): boolean {
  return !!a && !!b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

const dueGrid = computed(() => {
  const y = dueViewDate.value.getFullYear()
  const m = dueViewDate.value.getMonth()
  const first = new Date(y, m, 1)
  const start = first.getDay()
  const daysInMonth = new Date(y, m + 1, 0).getDate()
  const prevMonthDays = new Date(y, m, 0).getDate()
  const cells: {day: number, date: Date, other: boolean}[] = []
  for (let i = start - 1; i >= 0; i--) {
    cells.push({day: prevMonthDays - i, date: new Date(y, m - 1, prevMonthDays - i), other: true})
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({day: d, date: new Date(y, m, d), other: false})
  }
  const total = Math.ceil(cells.length / 7) * 7
  let next = 1
  while (cells.length < total) {
    cells.push({day: next, date: new Date(y, m + 1, next), other: true})
    next++
  }
  return cells
})

function dueMonthLabel(): string {
  return `${dueViewDate.value.getFullYear()}年${dueViewDate.value.getMonth() + 1}月`
}
function openDuePicker(e: MouseEvent) {
  e.stopPropagation()
  const due = store.activeTask?.dueDate
  dueViewDate.value = due ? new Date(due + 'T00:00:00') : new Date()
  duePickerOpen.value = true
}
function duePrevMonth() {
  dueViewDate.value = new Date(dueViewDate.value.getFullYear(), dueViewDate.value.getMonth() - 1, 1)
}
function dueNextMonth() {
  dueViewDate.value = new Date(dueViewDate.value.getFullYear(), dueViewDate.value.getMonth() + 1, 1)
}
async function pickDueDate(d: Date) {
  if (!store.activeTask) return
  await store.updateTaskField(store.activeTask.id, 'dueDate', fmtDate(d))
  duePickerOpen.value = false
}
async function clearDueDate() {
  if (!store.activeTask) return
  await store.updateTaskField(store.activeTask.id, 'dueDate', null)
  duePickerOpen.value = false
}

// ── 抽屉交互：Esc 关闭、点击外部关闭日历、打开时聚焦标题 ──
function onDocClick(e: MouseEvent) {
  if (duePickerOpen.value && duePickerRef.value && !duePickerRef.value.contains(e.target as Node)) {
    duePickerOpen.value = false
  }
  if (projectMenuProject.value && projectMenuRef.value && !projectMenuRef.value.contains(e.target as Node)) {
    closeProjectMenu()
  }
  if (actionMenuTask.value && !(e.target as HTMLElement).closest?.('.task-action-menu, .task-more-btn')) {
    closeActionMenu()
  }
}
function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  closeActionMenu()
  closeProjectMenu()
  sortMenuOpen.value = false
  duePickerOpen.value = false
  if (store.showDetail) store.closeDetail()
}
watch(() => store.showDetail, async (v) => {
  if (!v) return
  await nextTick()
  titleInput.value?.focus()
  titleInput.value?.select()
})

async function onDetailField(field: string, e: Event) {
  if (!store.activeTask) return
  const val = (e.target as HTMLInputElement | HTMLSelectElement).value
  await store.updateTaskField(store.activeTask.id, field, val || null)
}
async function onAddFollowUp() {
  if (!followUpText.value.trim() || !store.activeTask) return
  await store.addFollowUp(store.activeTask.id, followUpText.value.trim())
  followUpText.value = ''
}

onMounted(async () => {
  await store.loadProjects()
  document.addEventListener('click', onDocClick)
  window.addEventListener('keydown', onKeydown)
})
onUnmounted(() => {
  document.removeEventListener('click', onDocClick)
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div class="todo-root flex h-full min-h-0">
    <!-- ═══ 侧边栏（PRD TickTick 风格） ═══ -->
    <aside class="todo-sidebar">
      <!-- 时间过滤器 -->
      <div class="sidebar-section sidebar-filters">
        <button class="nav-item-row" :class="{active: store.view === 'today'}" @click="store.selectView('today')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>
          <span class="nav-item-label">今天</span>
          <span class="nav-item-count">{{ store.viewCounts.today || '' }}</span>
        </button>
        <button class="nav-item-row" :class="{active: store.view === 'week'}" @click="store.selectView('week')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <span class="nav-item-label">最近7天</span>
          <span class="nav-item-count">{{ store.viewCounts.week || '' }}</span>
        </button>
        <button class="nav-item-row" :class="{active: store.view === 'inbox'}" title="未设置截止日期的待办任务" @click="store.selectView('inbox')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>
          <span class="nav-item-label">收集箱</span>
          <span class="nav-item-count">{{ store.viewCounts.inbox || '' }}</span>
        </button>
      </div>

      <!-- 项目区 -->
      <div class="sidebar-section sidebar-projects">
        <div class="section-header">
          <span class="section-title">项目</span>
          <button class="btn-icon" title="项目管理" @click="showProjectManager = true">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/><path d="M2 10h20"/></svg>
          </button>
        </div>
        <div class="project-list">
          <div v-for="p in openProjects" :key="p.id" class="project-item"
               :class="{active: store.view === 'project' && store.activeProjectId === p.id}"
               @click="store.selectProject(p.id)"
               @contextmenu="openProjectMenu(p, $event)">
            <span class="project-dot"></span>
            <span class="project-name">{{ p.name }}</span>
            <span class="project-count">{{ store.projectTodoCount(p.id) || '' }}</span>
          </div>
          <div v-if="openProjects.length === 0" class="pm-empty">暂无进行中的项目</div>
        </div>
        <button class="add-project-btn" @click="showProjectManager = true">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          <span>添加项目</span>
        </button>
      </div>

      <!-- 状态集合 -->
      <div class="sidebar-section sidebar-collection">
        <button class="nav-item-row" :class="{active: store.view === 'completed'}" @click="store.selectView('completed')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          <span class="nav-item-label">已完成</span>
          <span class="nav-item-count">{{ store.viewCounts.completed || '' }}</span>
        </button>
        <button class="nav-item-row" :class="{active: store.view === 'abandoned'}" @click="store.selectView('abandoned')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          <span class="nav-item-label">已放弃</span>
          <span class="nav-item-count">{{ store.viewCounts.abandoned || '' }}</span>
        </button>
        <button class="nav-item-row" :class="{active: store.view === 'paused'}" @click="store.selectView('paused')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="10" y1="15" x2="10" y2="9"/><line x1="14" y1="15" x2="14" y2="9"/></svg>
          <span class="nav-item-label">暂停中</span>
          <span class="nav-item-count">{{ store.viewCounts.paused || '' }}</span>
        </button>
      </div>
    </aside>

    <!-- ═══ 主区 ═══ -->
    <section class="task-area">
      <header class="task-header">
        <div class="task-header-left">
          <span class="task-header-title">{{ headerTitle }}</span>
        </div>
        <div class="task-header-actions">
          <div class="search-wrap">
            <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input v-model="searchInput" placeholder="搜索任务..." @input="onSearch" />
            <button v-if="searchInput" class="search-clear" @click="searchInput = ''; onSearch()">×</button>
          </div>
          <div class="relative">
            <button class="sort-btn" title="排序" @click="sortMenuOpen = !sortMenuOpen">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/></svg>
            </button>
            <div v-if="sortMenuOpen" class="sort-dropdown" @mouseleave="sortMenuOpen = false">
              <div class="sort-dropdown-header">排序方式</div>
              <div v-for="o in sortOptions" :key="o.key" class="sort-option"
                   :class="{active: sortField === o.key}" @click="onSortOption(o.key)">
                <span>{{ o.label }}</span>
                <svg v-if="sortField === o.key" class="sort-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
              </div>
              <div class="sort-dropdown-divider"></div>
              <div class="sort-dir-toggle" @click="sortAsc = !sortAsc">
                <span>方向</span>
                <span style="color: var(--primary);">{{ sortAsc ? '↑ 升序' : '↓ 降序' }}</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      <!-- 快速添加（已放弃/暂停中视图不显示） -->
      <div v-if="canAddTask" class="task-add-bar">
        <input v-model="quickAddName" placeholder="添加任务，回车确认..." @keyup.enter="quickAdd" />
        <button class="task-add-btn" @click="quickAdd">添加</button>
      </div>

      <!-- 任务列表 -->
      <div class="task-list-wrap overflow-y-auto">
        <div v-if="sortedTasks.length === 0" class="task-empty">
          <svg class="w-10 h-10 mb-2 opacity-40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2"><polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/></svg>
          <div v-if="store.view === 'inbox'" class="text-caption">没有设置截止日期的待办任务会显示在这里</div>
          <div v-else class="text-caption">暂无任务</div>
        </div>
        <div v-else class="task-list">
          <div v-for="t in sortedTasks" :key="t.id" class="task-row"
               :class="[t.status, {done: t.status === 'done'}]"
               @dblclick="store.openDetail(t.id)">
            <div class="task-check" :class="{disabled: !canToggle(t)}" title="标记完成"
                 @click.stop="toggleDone(t)">
              <svg v-if="t.status === 'done'" class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg>
            </div>
            <div class="task-content">
              <div class="task-name" :title="t.name">{{ t.name }}</div>
              <div class="task-meta">
                <span v-if="store.view !== 'project'" class="task-project">{{ projectNameOf(t) }}</span>
                <span class="task-date" :class="{overdue: isOverdue(t)}">{{ formatDateLabel(t.dueDate) }}</span>
                <span class="priority-badge" :class="t.priority">{{ priorityCfg[t.priority]?.label }}</span>
              </div>
            </div>
            <button class="task-more-btn" title="更多操作" @click.stop="openActionMenu(t, $event)">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/></svg>
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>

  <!-- ═══ 任务操作浮窗（PRD） ═══ -->
  <Teleport to="body">
    <div v-if="actionMenuTask" class="task-action-menu"
         :style="{left: actionMenu.x + 'px', top: actionMenu.y + 'px'}"
         @mouseleave="closeActionMenu">
      <div class="action-menu-header">{{ actionMenuTask.name }}</div>
      <div class="action-menu-divider"></div>
      <template v-if="actionMenuTask.status === 'paused' || actionMenuTask.status === 'abandoned'">
        <div class="action-item" @click="executeAction('resume')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
          <span>恢复到待办</span>
        </div>
      </template>
      <template v-else>
        <div class="action-item" @click="executeAction('pause')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="10" y1="15" x2="10" y2="9"/><line x1="14" y1="15" x2="14" y2="9"/></svg>
          <span>暂停任务</span>
        </div>
        <div class="action-item" @click="executeAction('abandon')">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          <span>放弃任务</span>
        </div>
      </template>
      <div class="action-item danger" @click="executeAction('delete')">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
        <span>删除任务</span>
      </div>
    </div>
  </Teleport>

  <!-- ═══ 项目右键菜单（PRD：重命名/关闭/删除） ═══ -->
  <Teleport to="body">
    <div v-if="projectMenuProject" ref="projectMenuRef" class="project-context-menu"
         :style="{left: projectMenu.x + 'px', top: projectMenu.y + 'px'}"
         @mouseleave="closeProjectMenu">
      <div class="action-item" @click="executeProjectAction('rename')">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
        <span>重命名</span>
      </div>
      <div class="action-item" @click="executeProjectAction('close')">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
        <span>关闭</span>
      </div>
      <div class="action-menu-divider"></div>
      <div class="action-item danger" @click="executeProjectAction('delete')">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
        <span>删除</span>
      </div>
    </div>
  </Teleport>

  <!-- ═══ 任务详情抽屉（PRD 交互原型：标题内联编辑 + 三段式布局） ═══ -->
  <Teleport to="body">
    <Transition name="drawer-fade">
      <div v-if="store.showDetail && store.activeTask" class="fixed inset-0 z-40 flex">
        <div class="flex-1" style="background: rgba(15,23,42,0.35);" @click="store.closeDetail"></div>
        <aside class="task-drawer" aria-label="任务详情">
          <!-- 头部：内联标题 + 删除/关闭 -->
          <div class="drawer-header">
            <input ref="titleInput" class="drawer-title" :value="store.activeTask.name"
                   placeholder="未命名任务" aria-label="任务标题"
                   @input="onTitleInput" @blur="onTitleCommit" @keyup.enter="titleInput?.blur()" />
            <div class="drawer-header-actions">
              <button class="btn-icon drawer-delete-btn" title="删除任务" @click="confirmDeleteTask = store.activeTask">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>
              </button>
              <button class="btn-icon" title="关闭" @click="store.closeDetail">
                <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
              </button>
            </div>
          </div>

          <!-- 表单区：固定，不随跟进记录滚动 -->
          <div class="drawer-form">
            <div class="field-group">
              <label class="field-label">描述</label>
              <textarea class="field-textarea" :value="store.activeTask.description || ''"
                        @change="onDetailField('description', $event)" placeholder="添加任务描述..."></textarea>
            </div>
            <div class="compact-fields">
              <div class="compact-field">
                <span class="compact-label">状态</span>
                <select class="field-select compact-input" :value="store.activeTask.status" @change="onDetailField('status', $event)">
                  <option v-for="(s, k) in statusCfg" :key="k" :value="k">{{ s.label }}</option>
                </select>
              </div>
              <div class="compact-field">
                <span class="compact-label">优先级</span>
                <select class="field-select compact-input" :value="store.activeTask.priority" @change="onDetailField('priority', $event)">
                  <option v-for="(p, k) in priorityCfg" :key="k" :value="k">{{ p.label }}</option>
                </select>
              </div>
              <div class="compact-field">
                <span class="compact-label">负责人</span>
                <input type="text" class="field-input compact-input" :value="store.activeTask.assignee || ''"
                       @change="onDetailField('assignee', $event)" placeholder="可选" />
              </div>
              <div class="compact-field">
                <span class="compact-label">截止日期</span>
                <div ref="duePickerRef" class="date-picker">
                  <input type="text" class="field-input compact-input date-picker-input" :value="store.activeTask.dueDate || ''"
                         placeholder="选择日期" readonly @click="openDuePicker" />
                  <button type="button" class="date-picker-icon" aria-label="打开日历" @click="openDuePicker">
                    <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                  </button>
                  <div v-if="duePickerOpen" class="date-picker-panel">
                    <div class="date-picker-header">
                      <button type="button" class="date-picker-nav" aria-label="上月" @click="duePrevMonth">
                        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 18 9 12 15 6"/></svg>
                      </button>
                      <span class="date-picker-month">{{ dueMonthLabel() }}</span>
                      <button type="button" class="date-picker-nav" aria-label="下月" @click="dueNextMonth">
                        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 18 15 12 9 6"/></svg>
                      </button>
                    </div>
                    <div class="date-picker-weekdays">
                      <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
                    </div>
                    <div class="date-picker-days">
                      <button v-for="(c, i) in dueGrid" :key="i" type="button" class="date-picker-day"
                              :class="{other: c.other, selected: !c.other && isSameDay(c.date, selectedDueDate), today: isSameDay(c.date, new Date())}"
                              :disabled="c.other" @click="pickDueDate(c.date)">
                        {{ c.day }}
                      </button>
                    </div>
                    <div class="date-picker-footer">
                      <button type="button" class="date-picker-clear" @click="clearDueDate">清除</button>
                      <button type="button" class="date-picker-today" @click="pickDueDate(new Date())">今天</button>
                    </div>
                  </div>
                </div>
              </div>
              <div class="compact-field readonly">
                <span class="compact-label">创建时间</span>
                <span class="compact-value">{{ formatDateTime(store.activeTask.createdAt) }}</span>
              </div>
              <div class="compact-field readonly">
                <span class="compact-label">更新时间</span>
                <span class="compact-value">{{ formatDateTime(store.activeTask.updatedAt) }}</span>
              </div>
            </div>
          </div>

          <!-- 跟进记录区：唯一可滚动区域 -->
          <div class="drawer-followup">
            <div class="followup-title">跟进记录
              <span class="followup-count">{{ store.activeTask.followUps?.length || 0 }} 条</span>
            </div>
            <div class="followup-list">
              <div v-if="!store.activeTask.followUps || store.activeTask.followUps.length === 0" class="followup-empty">暂无跟进记录</div>
              <div v-for="f in [...(store.activeTask.followUps || [])].reverse()" :key="f.id" class="followup-item">
                <div class="followup-time">{{ formatDateTime(f.date) }}</div>
                <div class="followup-text">{{ f.text }}</div>
              </div>
            </div>
          </div>

          <!-- 底部：固定添加栏 -->
          <div class="drawer-footer">
            <input v-model="followUpText" placeholder="添加新的跟进记录..." @keyup.enter="onAddFollowUp" />
            <button class="btn-primary btn-followup-add" title="添加跟进记录" @click="onAddFollowUp">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
            </button>
          </div>
        </aside>
      </div>
    </Transition>
  </Teleport>

  <!-- ═══ 项目管理弹窗（PRD） ═══ -->
  <a-modal v-model:open="showProjectManager" title="项目管理" width="560px"
           :footer="null" :maskClosable="true" @cancel="showProjectManager = false">
    <div class="pm-add-row">
      <input v-model="pmNewName" placeholder="输入项目名称，按回车新建" @keyup.enter="onCreateProject" />
      <button class="btn-primary btn-sm" @click="onCreateProject">新建</button>
    </div>
    <template v-if="openProjects.length > 0">
      <div class="pm-section-label">进行中（{{ openProjects.length }}）</div>
      <div class="pm-list">
        <div v-for="p in openProjects" :key="p.id" class="pm-row">
          <div class="pm-row-info">
            <div class="pm-row-name">{{ p.name }}</div>
            <div class="pm-row-meta">{{ store.projectTaskCounts[p.id] ?? 0 }} 个任务</div>
          </div>
          <span class="pm-row-status active">进行中</span>
          <div class="pm-row-actions">
            <button class="pm-action-btn" @click="onCloseProject(p)">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="8" y1="12" x2="16" y2="12"/></svg>
              关闭
            </button>
            <button class="pm-action-btn danger" @click="confirmDeleteProject = p">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
              删除
            </button>
          </div>
        </div>
      </div>
    </template>
    <template v-if="closedProjects.length > 0">
      <div class="pm-section-label" style="margin-top: 16px;">已关闭（{{ closedProjects.length }}）</div>
      <div class="pm-list">
        <div v-for="p in closedProjects" :key="p.id" class="pm-row closed">
          <div class="pm-row-info">
            <div class="pm-row-name">{{ p.name }}</div>
            <div class="pm-row-meta">{{ store.projectTaskCounts[p.id] ?? 0 }} 个任务</div>
          </div>
          <span class="pm-row-status closed">已关闭</span>
          <div class="pm-row-actions">
            <button class="pm-action-btn" @click="onReopenProject(p)">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>
              重启
            </button>
            <button class="pm-action-btn danger" @click="confirmDeleteProject = p">
              <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
              删除
            </button>
          </div>
        </div>
      </div>
    </template>
    <div v-if="openProjects.length === 0 && closedProjects.length === 0" class="pm-empty">暂无项目，请在上方新建</div>
  </a-modal>

  <!-- ═══ 删除确认（任务） ═══ -->
  <a-modal v-model:open="confirmDeleteTaskVisible" title="删除任务" width="400px" :footer="null" :maskClosable="true">
    <div class="flex items-start gap-3">
      <div class="confirm-icon-wrap">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
      </div>
      <div>
        <p class="text-body">确定要删除任务 <b>{{ confirmDeleteTask?.name }}</b> 吗？</p>
        <p class="text-caption mt-1" style="color: var(--state-error);">删除后不可恢复。</p>
      </div>
    </div>
    <div class="flex justify-end gap-2 mt-4">
      <a-button @click="confirmDeleteTask = null">取消</a-button>
      <a-button type="primary" danger @click="onDeleteTask">确认删除</a-button>
    </div>
  </a-modal>

  <!-- ═══ 删除确认（项目，带任务列表预览） ═══ -->
  <a-modal v-model:open="confirmDeleteProjectVisible" title="删除项目" width="420px" :footer="null" :maskClosable="true">
    <div class="flex items-start gap-3">
      <div class="confirm-icon-wrap">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/></svg>
      </div>
      <div>
        <p class="text-body">确定要删除项目 <span class="confirm-warn">{{ confirmDeleteProject?.name }}</span> 吗？</p>
        <p class="text-caption mt-1" style="color: var(--state-error);">
          该项目下共有 <span class="confirm-warn">{{ deleteProjectTasks.length }}</span> 个任务，删除后任务将一并清除且不可恢复：
        </p>
        <ul class="confirm-task-list">
          <li v-for="t in deleteProjectTasks.slice(0, 5)" :key="t.id">{{ t.name }}</li>
          <li v-if="deleteProjectTasks.length > 5">...及其他 {{ deleteProjectTasks.length - 5 }} 个任务</li>
        </ul>
      </div>
    </div>
    <div class="flex justify-end gap-2 mt-4">
      <a-button @click="confirmDeleteProject = null">取消</a-button>
      <a-button type="primary" danger @click="onDeleteProject">确认删除</a-button>
    </div>
  </a-modal>

  <!-- ═══ 重命名项目弹窗（PRD） ═══ -->
  <a-modal v-model:open="renameVisible" title="重命名项目" width="400px"
           :footer="null" :maskClosable="true" @cancel="renameTarget = null">
    <label class="rename-label">项目名称</label>
    <input ref="renameInputRef" v-model="renameName" class="rename-input"
           placeholder="输入新项目名称" maxlength="50"
           @keyup.enter="onRenameProject" @keyup.esc="renameTarget = null" />
    <div class="flex justify-end gap-2 mt-4">
      <a-button @click="renameTarget = null">取消</a-button>
      <a-button type="primary" @click="onRenameProject">确认</a-button>
    </div>
  </a-modal>

  <!-- ═══ 关闭项目确认弹窗（PRD：数据保留，移入已关闭） ═══ -->
  <a-modal v-model:open="confirmCloseVisible" title="关闭项目" width="400px"
           :footer="null" :maskClosable="true" @cancel="confirmCloseProject = null">
    <div class="flex items-start gap-3">
      <div class="confirm-icon-wrap">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      </div>
      <div>
        <p class="text-body">确定要关闭项目 <span class="confirm-warn">{{ confirmCloseProject?.name }}</span> 吗？</p>
        <p class="text-caption mt-1">关闭后该项目将移入「已关闭」，侧边栏不再显示，但任务数据仍会保留。</p>
      </div>
    </div>
    <div class="flex justify-end gap-2 mt-4">
      <a-button @click="confirmCloseProject = null">取消</a-button>
      <a-button type="primary" @click="onConfirmCloseProject">确认关闭</a-button>
    </div>
  </a-modal>
</template>

<style scoped>
/* ── 布局 ── */
.todo-root {
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

/* ═══ 侧边栏（PRD TickTick 风格） ═══ */
.todo-sidebar {
  width: 260px;
  flex-shrink: 0;
  min-width: 0;
  height: 100%;
  background: var(--card);
  border-right: 1px solid var(--border);
  box-shadow: 1px 0 4px rgba(15, 23, 42, 0.03);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.sidebar-section { flex-shrink: 0; }
.sidebar-filters { padding: 10px 8px 6px; }
.sidebar-projects { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 6px 8px 0; }
.sidebar-collection { padding: 6px 8px 10px; border-top: 1px solid var(--border); }
.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px 6px;
}
.section-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.nav-item-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 10px;
  border: none;
  border-radius: var(--radius-md);
  background: transparent;
  cursor: pointer;
  position: relative;
  font-size: 13px;
  color: var(--ink-2);
  transition: background 140ms ease, color 140ms ease;
}
.nav-item-row:hover { background: var(--muted); color: var(--ink); }
.nav-item-row.active { background: var(--muted); color: var(--primary); font-weight: 500; }
.nav-item-row svg { flex-shrink: 0; color: var(--ink-3); }
.nav-item-row.active svg { color: var(--primary); }
.nav-item-label { flex: 1; text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.nav-item-count { font-size: 11px; color: var(--ink-3); flex-shrink: 0; }
.nav-item-row.active .nav-item-count { color: var(--primary); }
.btn-icon {
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.btn-icon:hover { background: var(--muted); color: var(--ink); }
.project-list { flex: 1; overflow-y: auto; padding: 2px 0 4px; min-height: 0; }
.project-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  cursor: pointer;
  position: relative;
  font-size: 13px;
  color: var(--ink-2);
  transition: background 140ms ease, color 140ms ease;
}
.project-item:hover { background: var(--muted); color: var(--ink); }
.project-item.active { background: var(--muted); color: var(--primary); font-weight: 500; }
.project-dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: var(--primary); }
.project-name { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.project-count { font-size: 11px; color: var(--ink-3); flex-shrink: 0; }
.project-item.active .project-count { color: var(--primary); }
.add-project-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 1px dashed var(--border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--ink-3);
  font-size: 13px;
  cursor: pointer;
  margin-top: 4px;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
}
.add-project-btn:hover {
  border-color: var(--primary);
  color: var(--primary);
  background: rgba(79, 109, 247, 0.04);
}
.pm-empty { padding: 16px 8px; text-align: center; color: var(--ink-3); font-size: 12px; font-style: italic; }

/* ═══ 主区 ═══ */
.task-area {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--card);
}
.task-header {
  height: 52px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  gap: 16px;
}
.task-header-title { font-size: 16px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.task-header-actions { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.search-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  padding: 0 10px;
  height: 32px;
  color: var(--ink-3);
  transition: border-color 140ms ease;
}
.search-wrap:focus-within { border-color: var(--primary); }
.search-wrap input {
  border: none;
  background: transparent;
  outline: none;
  font-size: 13px;
  color: var(--ink);
  width: 140px;
}
.search-wrap input::placeholder { color: var(--ink-3); }
.search-clear { border: none; background: transparent; color: var(--ink-3); cursor: pointer; font-size: 14px; line-height: 1; padding: 0; }
.sort-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--ink-2);
  cursor: pointer;
  transition: border-color 140ms ease, color 140ms ease, background 140ms ease;
}
.sort-btn:hover { border-color: var(--primary); color: var(--primary); background: rgba(79, 109, 247, 0.04); }
.sort-dropdown {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 30;
  width: 180px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sort-dropdown-header {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  padding: 4px 8px 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.sort-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.sort-option:hover { background: var(--muted); color: var(--ink); }
.sort-option.active { color: var(--primary); font-weight: 500; }
.sort-option .sort-check { width: 14px; height: 14px; margin-left: auto; color: var(--primary); }
.sort-dropdown-divider { height: 1px; background: var(--border); margin: 4px 0; }
.sort-dir-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background 140ms ease;
}
.sort-dir-toggle:hover { background: var(--muted); }

/* 快速添加 */
.task-add-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 24px;
  border-bottom: 1px solid var(--border);
}
.task-add-bar input {
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--ink);
  font-size: 14px;
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.task-add-bar input:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(79, 109, 247, 0.12); }
.task-add-bar input::placeholder { color: var(--ink-3); }
.task-add-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: var(--radius-md);
  background: var(--primary);
  color: var(--primary-foreground);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: background 140ms ease, transform 140ms ease;
}
.task-add-btn:hover { background: #3D5AE6; }
.task-add-btn:active { transform: scale(0.98); }

/* 任务列表（PRD 行样式） */
.task-list-wrap { flex: 1; overflow-y: auto; position: relative; }
.task-list { padding: 8px 16px 24px; }
.task-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 64px 0;
  color: var(--ink-3);
}
.task-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 38px;
  padding: 6px 8px;
  border-radius: var(--radius-md);
  cursor: pointer;
  position: relative;
  transition: background 140ms ease;
}
.task-row:hover { background: rgba(79, 109, 247, 0.04); }
.task-check {
  width: 16px;
  height: 16px;
  border-radius: var(--radius-sm);
  border: 1.5px solid var(--border);
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--primary-foreground);
  flex-shrink: 0;
  cursor: pointer;
  transition: background 140ms ease, border-color 140ms ease;
}
.task-check:hover { border-color: var(--primary); }
.task-check.disabled { opacity: 0.3; cursor: not-allowed; pointer-events: none; }
.task-row.done .task-check { background: var(--primary); border-color: var(--primary); }
.task-content { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; }
.task-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.task-row:hover .task-name { color: var(--primary); }
.task-meta { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.task-project { font-size: 11px; color: var(--ink-3); white-space: nowrap; }
.task-date { font-size: 12px; color: var(--ink-2); white-space: nowrap; }
.task-date.overdue { color: var(--state-error); }
.priority-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 9999px;
  font-size: 10px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.02em;
  flex-shrink: 0;
}
.priority-badge.high { background: rgba(220, 38, 38, 0.10); color: var(--state-error); }
.priority-badge.medium { background: rgba(217, 119, 6, 0.12); color: var(--state-warning); }
.priority-badge.low { background: var(--muted); color: var(--ink-2); }
.task-more-btn {
  width: 28px;
  height: 28px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 140ms ease, color 140ms ease;
}
.task-more-btn:hover { background: var(--muted); color: var(--ink); }

/* 已完成置灰（参考滴答清单） */
.task-row.done {
  opacity: 0.75;
}
.task-row.done .task-name {
  color: var(--ink-3);
  text-decoration: line-through;
  font-weight: 400;
}
.task-row.done:hover .task-name { color: var(--ink-3); }
.task-row.done .task-date,
.task-row.done .task-project { color: var(--ink-3); }
.task-row.paused .task-name { color: var(--state-warning); }
.task-row.abandoned { opacity: 0.7; }
.task-row.abandoned .task-name { color: var(--ink-3); text-decoration: line-through; font-weight: 400; }

/* ═══ 任务操作浮窗（PRD） ═══ */
.task-action-menu {
  position: fixed;
  z-index: 60;
  width: 200px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.action-menu-header {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-3);
  padding: 4px 8px 6px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.action-menu-divider { height: 1px; background: var(--border); margin: 4px 0; }
.action-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 8px;
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease;
}
.action-item:hover { background: var(--muted); color: var(--ink); }
.action-item.danger { color: var(--state-error); }
.action-item.danger:hover { background: rgba(220, 38, 38, 0.06); }

/* ═══ 项目右键菜单（PRD） ═══ */
.project-context-menu {
  position: fixed;
  z-index: 60;
  width: 160px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  padding: 4px;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

/* ═══ 详情抽屉（PRD 交互原型：三段式布局） ═══ */
.task-drawer {
  width: 520px;
  max-width: 100%;
  height: 100%;
  background: var(--card);
  border-left: 1px solid var(--border);
  box-shadow: var(--shadow-3);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transform: translateX(0);
  transition: transform 200ms ease;
}
.drawer-fade-enter-active, .drawer-fade-leave-active { transition: opacity 200ms ease; }
.drawer-fade-enter-from, .drawer-fade-leave-to { opacity: 0; }
.drawer-fade-enter-from .task-drawer, .drawer-fade-leave-to .task-drawer { transform: translateX(100%); }

/* 头部：内联标题 */
.drawer-header {
  height: 56px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 16px 0 20px;
}
.drawer-header-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.drawer-title {
  flex: 1;
  min-width: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--ink);
  line-height: 1.3;
  border: 1px solid transparent;
  border-radius: var(--radius-md);
  background: transparent;
  padding: 5px 8px;
  margin: 0 -8px;
  outline: none;
  transition: border-color 140ms ease, background 140ms ease;
}
.drawer-title:hover { background: var(--muted); }
.drawer-title:focus { border-color: var(--primary); background: var(--card); }
.drawer-delete-btn:hover { background: rgba(220, 38, 38, 0.08); color: var(--state-error); }

/* 表单区：固定，不滚动 */
.drawer-form { flex-shrink: 0; padding: 14px 20px 16px; border-bottom: 1px solid var(--border); }
.field-group { margin-bottom: 12px; }
.field-label { display: block; font-size: 12px; font-weight: 500; color: var(--ink-2); margin-bottom: 6px; }
.field-input, .field-textarea, .field-select {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 7px 10px;
  font-size: 13px;
  color: var(--ink);
  background: var(--card);
  outline: none;
  transition: border-color 140ms ease;
}
.field-input:focus, .field-textarea:focus, .field-select:focus {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(79, 109, 247, 0.12);
}
.field-textarea { min-height: 72px; resize: vertical; font-family: var(--font-sans); line-height: 1.6; }

/* 紧凑字段区：3 列网格 */
.compact-fields { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.compact-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.compact-label { font-size: 11px; font-weight: 500; color: var(--ink-3); }
.compact-input { padding: 5px 8px; font-size: 12px; height: 30px; }
.compact-field.readonly .compact-value {
  padding: 5px 8px;
  font-size: 12px;
  color: var(--ink-2);
  background: var(--muted);
  border-radius: var(--radius-md);
  min-height: 30px;
  display: flex;
  align-items: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 跟进记录区：唯一可滚动区域 */
.drawer-followup { flex: 1; overflow-y: auto; padding: 14px 20px; min-height: 0; }
.followup-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--ink);
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.followup-count {
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
  background: var(--muted);
  padding: 2px 8px;
  border-radius: 999px;
}
.followup-list { display: flex; flex-direction: column; gap: 8px; }
.followup-item {
  background: var(--muted);
  border-radius: var(--radius-md);
  padding: 8px 12px;
  font-size: 13px;
  line-height: 1.5;
}
.followup-time { font-size: 11px; color: var(--ink-3); margin-bottom: 3px; }
.followup-text { color: var(--ink); }
.followup-empty { font-size: 13px; color: var(--ink-3); font-style: italic; }

/* 底部：固定添加栏 */
.drawer-footer {
  flex-shrink: 0;
  padding: 12px 20px;
  border-top: 1px solid var(--border);
  display: flex;
  gap: 8px;
}
.drawer-footer input {
  flex: 1;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 8px 10px;
  font-size: 13px;
  outline: none;
  color: var(--ink);
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.drawer-footer input:focus { border-color: var(--primary); box-shadow: 0 0 0 3px rgba(79, 109, 247, 0.12); }
.btn-followup-add { padding: 0 12px; }
.btn-followup-add svg { width: 16px; height: 16px; }

/* 自定义日期选择器 */
.date-picker { position: relative; width: 100%; }
.date-picker-input { padding-right: 28px; cursor: pointer; }
.date-picker-icon {
  position: absolute;
  right: 6px;
  top: 50%;
  transform: translateY(-50%);
  width: 20px;
  height: 20px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--ink-3);
  cursor: pointer;
  padding: 0;
  pointer-events: none;
}
.date-picker-panel {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 60;
  width: 260px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-3);
  padding: 12px;
  font-size: 13px;
  color: var(--ink);
}
.date-picker-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.date-picker-month { font-weight: 600; font-size: 13px; color: var(--ink); }
.date-picker-nav {
  width: 24px;
  height: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  color: var(--ink-2);
  cursor: pointer;
  border-radius: var(--radius-sm);
  transition: background 140ms ease, color 140ms ease;
}
.date-picker-nav:hover { background: var(--muted); color: var(--ink); }
.date-picker-weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
  margin-bottom: 6px;
}
.date-picker-weekdays span {
  text-align: center;
  font-size: 11px;
  font-weight: 500;
  color: var(--ink-3);
  height: 26px;
  line-height: 26px;
}
.date-picker-days { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; }
.date-picker-day {
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--radius-sm);
  cursor: pointer;
  font-size: 12px;
  color: var(--ink);
  background: transparent;
  border: none;
  padding: 0;
  transition: background 140ms ease, color 140ms ease;
}
.date-picker-day:hover:not(:disabled) { background: var(--muted); }
.date-picker-day.other { color: var(--ink-3); cursor: default; }
.date-picker-day.selected {
  background: var(--primary);
  color: var(--primary-foreground);
  font-weight: 600;
}
.date-picker-day.today { box-shadow: inset 0 0 0 1.5px var(--primary); color: var(--primary); font-weight: 500; }
.date-picker-day.selected.today { color: var(--primary-foreground); }
.date-picker-footer {
  display: flex;
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}
.date-picker-footer button {
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  border: none;
  background: transparent;
  color: var(--primary);
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  transition: background 140ms ease;
}
.date-picker-footer button:hover { background: rgba(79, 109, 247, 0.08); }

/* ═══ 重命名项目弹窗 ═══ */
.rename-label {
  display: block;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-2);
  margin-bottom: 6px;
}
.rename-input {
  width: 100%;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 8px 10px;
  font-size: 13px;
  color: var(--ink);
  background: var(--card);
  outline: none;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.rename-input:focus {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(79, 109, 247, 0.12);
}

/* ═══ 确认弹窗红色强调 ═══ */
.confirm-warn {
  color: var(--state-error);
  font-weight: 600;
}

/* ═══ 项目管理弹窗 ═══ */
.pm-add-row { display: flex; gap: 8px; margin-bottom: 16px; }
.pm-add-row input {
  flex: 1;
  height: 32px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  padding: 0 12px;
  font-size: 13px;
  color: var(--ink);
  background: var(--card);
  outline: none;
}
.pm-add-row input:focus { border-color: var(--primary); }
.pm-section-label { font-size: 12px; font-weight: 600; color: var(--ink-2); margin-bottom: 8px; }
.pm-list { display: flex; flex-direction: column; gap: 2px; }
.pm-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  transition: background 140ms ease;
}
.pm-row:hover { background: var(--muted); }
.pm-row-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.pm-row-name { font-size: 14px; font-weight: 500; color: var(--ink); }
.pm-row.closed .pm-row-name { color: var(--ink-2); }
.pm-row-meta { font-size: 12px; color: var(--ink-3); }
.pm-row-status {
  display: inline-flex;
  align-items: center;
  padding: 2px 7px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
  flex-shrink: 0;
}
.pm-row-status.active { background: rgba(22, 163, 74, 0.10); color: var(--state-success); }
.pm-row-status.closed { background: var(--muted); color: var(--ink-2); }
.pm-row-actions { display: flex; gap: 4px; flex-shrink: 0; }
.pm-action-btn {
  height: 26px;
  padding: 0 10px;
  border-radius: var(--radius-sm);
  border: none;
  font-size: 12px;
  cursor: pointer;
  background: var(--muted);
  color: var(--ink-2);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background 140ms ease;
}
.pm-action-btn:hover { background: var(--border); }
.pm-action-btn.danger { color: var(--state-error); }
.pm-action-btn.danger:hover { background: rgba(220, 38, 38, 0.08); }

/* ═══ 通用按钮 ═══ */
.btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: var(--primary);
  color: var(--primary-foreground);
  border: none;
  border-radius: var(--radius-md);
  padding: 8px 12px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: filter 140ms ease;
  white-space: nowrap;
}
.btn-primary:hover { filter: brightness(0.92); }
.btn-sm { padding: 6px 10px; font-size: 12px; }

/* ═══ 删除确认 ═══ */
.confirm-icon-wrap {
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: rgba(220, 38, 38, 0.10);
  color: var(--state-error);
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
.confirm-task-list {
  margin: 8px 0 0;
  padding-left: 18px;
  font-size: 13px;
  color: var(--ink-2);
  max-height: 120px;
  overflow-y: auto;
}
.confirm-task-list li { margin-bottom: 2px; }
</style>
