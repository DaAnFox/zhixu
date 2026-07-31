<script lang="ts" setup>
import {onMounted, ref, computed, nextTick} from 'vue'
import {useProjectStore} from '../stores/project'
import {PlusOutlined, CloseOutlined, CheckOutlined} from '@ant-design/icons-vue'

const store = useProjectStore()

const renamingProject = ref<string | null>(null)
const renameValue = ref('')
const showNewProject = ref(false)
const newProjectName = ref('')
const followUpText = ref('')

// ── New task slide-over panel ──
const showNewTask = ref(false)
const newTaskForm = ref({name: '', priority: 'medium', dueDate: '', description: ''})

// ── Delete confirmation ──
const confirmDeleteId = ref<string | null>(null)

const openProjects = computed(() => store.projects.filter(p => p.status !== 'closed'))
const closedProjects = computed(() => store.projects.filter(p => p.status === 'closed'))
const showClosedList = ref(false)

// 项目关闭/重开
const confirmProjectAction = ref<{id: string, action: 'close' | 'reopen'} | null>(null)
const confirmProjectActionVisible = computed({
  get: () => confirmProjectAction.value !== null,
  set: (v: boolean) => { if (!v) confirmProjectAction.value = null },
})

const priorityCfg: Record<string, {label: string, bg: string, color: string}> = {
  high:  {label: '高', bg: 'rgba(201,83,74,0.1)', color: '#C9534A'},
  medium:{label: '中', bg: 'rgba(212,148,58,0.12)', color: '#D4943A'},
  low:   {label: '低', bg: 'var(--muted)', color: 'var(--muted-foreground)'},
}

const statusCfg: Record<string, {label: string, bg: string, color: string}> = {
  todo:       {label: '待办', bg: 'var(--muted)', color: 'var(--muted-foreground)'},
  in_progress:{label: '进行中', bg: 'rgba(232,131,42,0.1)', color: '#E8832A'},
  done:       {label: '已完成', bg: 'rgba(74,157,110,0.1)', color: '#4A9D6E'},
}

const filterTabs = ['全部', '待办', '进行中', '已完成']

// ── 排序 ──
const sortField = ref<string>('')
const sortAsc = ref(true)
const sortedTasks = computed(() => {
  const list = [...store.filteredTasks]
  if (!sortField.value) return list
  list.sort((a: any, b: any) => {
    let va = a[sortField.value] ?? '', vb = b[sortField.value] ?? ''
    if (sortField.value === 'priority') { const o: any = {high:2, medium:1, low:0}; va = o[va]??0; vb = o[vb]??0 }
    if (sortField.value === 'dueDate' || sortField.value === 'name') { va = String(va); vb = String(vb) }
    if (typeof va === 'number') return sortAsc.value ? va - vb : vb - va
    return sortAsc.value ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va))
  })
  return list
})
function toggleSort(field: string) {
  if (sortField.value === field) { sortAsc.value = !sortAsc.value }
  else { sortField.value = field; sortAsc.value = true }
}
function sortIcon(field: string) {
  if (sortField.value !== field) return '↕'
  return sortAsc.value ? '↑' : '↓'
}

const columns: any = [
  { title: '', dataIndex: 'id', width: 50 },
  { title: '任务名称', dataIndex: 'name', sorter: true },
  { title: '优先级', dataIndex: 'priority', sorter: true },
  { title: '状态', dataIndex: 'status', sorter: true },
  { title: '截止日期', dataIndex: 'dueDate', sorter: true },
  { title: '最近跟进', dataIndex: 'latestFollowUp' },
]

function onTableChange(pagination: any, filters: any, sorter: any) {
  if (sorter.order) {
    sortField.value = sorter.field
    sortAsc.value = sorter.order === 'ascend'
  } else {
    sortField.value = ''
    sortAsc.value = true
  }
}

const customRow = (record: any) => ({
  onClick: () => store.openDetail(record.id),
})

const rowClass = (record: any) => record.id === store.activeTaskId ? 'bg-row-active' : ''

onMounted(async () => {
  await store.loadProjects()
  if (store.activeProjectId) await store.loadTasks()
})

async function onSelectProject(id: string) { store.selectProject(id) }

async function onCreateProject() {
  if (!newProjectName.value.trim()) return
  await store.addProject(newProjectName.value.trim())
  newProjectName.value = ''
  showNewProject.value = false
}

function startRename(p: any) { renamingProject.value = p.id; renameValue.value = p.name }

async function confirmRename(id: string) {
  const p = store.projects.find(x => x.id === id)
  if (renameValue.value.trim() && renameValue.value.trim() !== p?.name)
    await store.renameProject(id, renameValue.value.trim())
  renamingProject.value = null
}

function formatDate(d: string | undefined | null) { return d || '-' }
function getLatestFollowUp(task: any): string {
  if (!task.followUps || task.followUps.length === 0) return '-'
  return task.followUps[0].date.slice(5)
}

// ── New task panel ──
function openNewTaskPanel() {
  newTaskForm.value = {name: '', priority: 'medium', dueDate: '', description: ''}
  nextTick(() => { showNewTask.value = true })
}

async function saveNewTask() {
  if (!newTaskForm.value.name.trim() || !store.activeProjectId) return
  // 直接使用 addTask 结果，避免 tasks 数组竞态
  const tasksBefore = store.tasks.length
  await store.addTask(newTaskForm.value.name.trim())
  if (store.tasks.length > tasksBefore) {
    const t = store.tasks[store.tasks.length - 1]
    await store.updateTaskField(t.id, 'priority', newTaskForm.value.priority)
    if (newTaskForm.value.dueDate) await store.updateTaskField(t.id, 'dueDate', newTaskForm.value.dueDate)
    if (newTaskForm.value.description) await store.updateTaskField(t.id, 'description', newTaskForm.value.description)
    await store.loadTasks()
  }
  showNewTask.value = false
}

// ── Quick complete ──
async function toggleDone(task: any, e: Event) {
  e.stopPropagation()
  const newStatus = task.status === 'done' ? 'todo' : 'done'
  await store.updateTaskField(task.id, 'status', newStatus)
}

// 状态快捷切换：待办→进行中→已完成→待办
async function quickToggleStatus(task: any) {
  const order = ['todo', 'in_progress', 'done']
  const idx = order.indexOf(task.status)
  const next = order[(idx + 1) % order.length]
  await store.updateTaskField(task.id, 'status', next)
}

// ── Delete confirmation ──
function requestDelete(taskId: string, e: Event) {
  e.stopPropagation()
  confirmDeleteId.value = taskId
}
async function confirmDelete() {
  if (!confirmDeleteId.value) return
  await store.removeTask(confirmDeleteId.value)
  confirmDeleteId.value = null
}
function cancelDelete(e: Event) {
  e.stopPropagation()
  confirmDeleteId.value = null
}

function onStatusFilter(tab: string) { store.statusFilter = tab }

// ── 项目关闭/重开 ──
async function confirmProjectClose() {
  if (!confirmProjectAction.value) return
  const {id, action} = confirmProjectAction.value
  if (action === 'close') {
    await store.updateProjectStatus(id, 'closed')
  } else {
    await store.updateProjectStatus(id, 'active')
  }
  confirmProjectAction.value = null
}

function cyclePriority(current: string) { const o = ['high', 'medium', 'low']; return o[(o.indexOf(current) + 1) % o.length] }
function cycleStatus(current: string) { const o = ['todo', 'in_progress', 'done']; return o[(o.indexOf(current) + 1) % o.length] }

async function onAddFollowUp() {
  if (!followUpText.value.trim() || !store.activeTask) return
  await store.addFollowUp(store.activeTask.id, followUpText.value.trim())
  // 添加跟进后自动将任务状态改为"进行中"
  if (store.activeTask.status === 'todo') {
    await store.updateTaskField(store.activeTask.id, 'status', 'in_progress')
  }
  followUpText.value = ''
}

async function onDetailSave() {
  if (!store.activeTask) return
  await store.updateTaskField(store.activeTask.id, 'name', store.activeTask.name)
  await store.updateTaskField(store.activeTask.id, 'description', store.activeTask.description)
  await store.loadTasks()
  store.closeDetail()
}
</script>

<template>
  <div class="flex flex-col h-full">
    <!-- 模块工具栏 -->
    <header class="h-11 flex items-center px-5 shrink-0 gap-3"
            style="background: var(--card); border-bottom: 1px solid var(--border);">
      <a-button @click="showNewProject = true" class="flex items-center gap-1.5">
        <template #icon><PlusOutlined /></template>
        新建项目
      </a-button>
      <div class="w-px h-5" style="background: var(--border);"></div>

      <div class="flex items-center gap-1 flex-1 overflow-hidden">
        <template v-for="p in openProjects" :key="p.id">
          <div class="relative group" @dblclick="startRename(p)">
            <button @click="onSelectProject(p.id)"
                    class="flex items-center gap-1 px-3 py-1.5 rounded-[var(--radius-md)] text-sm font-medium transition-colors max-w-[160px]"
                    :class="store.activeProjectId === p.id ? 'bg-[var(--color-primary-50)] text-[var(--primary)]' : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:bg-[var(--muted)]'">
              <span class="truncate">{{ p.name }}</span>
            </button>
            <button @click.stop="confirmProjectAction = {id: p.id, action: 'close'}"
                    class="absolute -right-1 -top-1 w-4 h-4 flex items-center justify-center rounded-full opacity-0 group-hover:opacity-100 transition-opacity"
                    style="background: var(--muted); color: var(--muted-foreground);" title="关闭项目">
              <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </template>
      </div>
      <div v-if="closedProjects.length > 0" class="w-px h-5" style="background: var(--border);"></div>
      <div class="relative" v-if="closedProjects.length > 0">
        <button @click="showClosedList = !showClosedList" class="flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-md)] text-xs transition-colors" style="color: var(--muted-foreground);">
          <span>已关闭 ({{ closedProjects.length }})</span>
          <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
        </button>
        <div v-if="showClosedList" class="absolute top-full left-0 mt-1 z-30 w-56 rounded-[var(--radius-md)] border py-1"
             style="background: var(--card); border-color: var(--border); box-shadow: 0 4px 12px rgba(0,0,0,0.1);"
             @mouseleave="showClosedList = false">
          <button v-for="p in closedProjects" :key="p.id"
                  @click="onSelectProject(p.id); showClosedList = false"
                  class="w-full text-left flex items-center justify-between px-3 py-1.5 text-sm hover:bg-[var(--muted)] transition-colors"
                  :class="store.activeProjectId === p.id ? 'text-[var(--primary)]' : 'text-[var(--muted-foreground)]'">
            <span>{{ p.name }}</span>
            <button @click.stop="confirmProjectAction = {id: p.id, action: 'reopen'}"
                    class="text-[11px] px-2 py-0.5 rounded-full transition-colors"
                    style="background: var(--color-primary-100); color: var(--primary);">重新开启</button>
          </button>
        </div>
      </div>
    </header>

    <!-- 内容区 -->
    <div class="flex-1 min-h-0 flex flex-col overflow-hidden">
      <!-- 无项目 -->
      <div v-if="store.projects.length === 0" class="flex-1 flex flex-col items-center justify-center" style="color: var(--muted-foreground);">
        <svg class="w-16 h-16 mb-4 opacity-30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/>
        </svg>
        <p class="text-body font-medium">还没有项目</p>
        <p class="text-caption mt-1 mb-4">创建你的第一个项目来管理任务</p>
        <a-button type="primary" @click="showNewProject = true">
          <template #icon><PlusOutlined /></template>
          新建项目
        </a-button>
      </div>

      <template v-if="store.projects.length > 0">
        <!-- 筛选 Tab -->
        <div class="flex items-center gap-5 px-5 pt-3 border-b" style="border-color: var(--border);">
          <button v-for="tab in filterTabs" :key="tab"
                  @click="onStatusFilter(tab === '全部' ? 'all' : tab)"
                  class="pb-2 text-sm font-medium -mb-px transition-colors"
                  :style="store.statusFilter === (tab === '全部' ? 'all' : tab) ? 'color: var(--primary); border-bottom: 2px solid var(--primary);' : 'color: var(--muted-foreground);'">{{ tab }}</button>
        </div>

        <div class="flex-1 overflow-y-auto">
          <!-- 空任务 -->
          <div v-if="store.tasks.length === 0" class="flex flex-col items-center justify-center py-24" style="color: var(--muted-foreground);">
            <svg class="w-14 h-14 mb-4 opacity-30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2">
              <rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/>
            </svg>
            <p class="text-body font-medium">暂无任务</p>
            <p class="text-caption mt-1 mb-4">为「{{ store.activeProject?.name }}」添加第一个任务</p>
            <a-button type="primary" @click="openNewTaskPanel">
              <template #icon><PlusOutlined /></template>
              新建任务
            </a-button>
          </div>

          <!-- 任务表格 -->
          <div v-if="store.tasks.length > 0" class="p-5">
            <div class="flex items-center justify-between mb-3">
              <span class="text-caption font-medium">{{ store.activeProject?.name }} · {{ store.tasks.length }} 个任务</span>
              <a-button @click="openNewTaskPanel" type="primary" ghost>
                <template #icon><PlusOutlined /></template>
                新建任务
              </a-button>
            </div>

            <!-- 筛选无结果 -->
            <div v-if="store.filteredTasks.length === 0" class="flex flex-col items-center justify-center py-16" style="color: var(--muted-foreground);">
              <svg class="w-10 h-10 mb-3 opacity-30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
              <p class="text-caption">当前筛选条件下没有任务</p>
            </div>

            <a-table :columns="columns" :data-source="sortedTasks" row-key="id"
                     :pagination="false"
                     @change="onTableChange" :customRow="customRow"
                     :row-class-name="rowClass"
                     class="w-full text-sm">
              <template #bodyCell="{ column, record }">
                <template v-if="column.dataIndex === 'id'">
                  <div class="inline-flex items-center justify-center w-5 h-5 rounded-full border-2 transition-all cursor-pointer"
                       :style="record.status === 'done'
                         ? 'background: var(--state-success); border-color: var(--state-success);'
                         : 'border-color: var(--color-neutral-400);'"
                       @click="toggleDone(record, $event)">
                    <CheckOutlined v-if="record.status === 'done'" class="w-3 h-3 text-white" />
                  </div>
                </template>
                <template v-else-if="column.dataIndex === 'name'">
                  <span class="font-medium whitespace-nowrap truncate max-w-[200px]"
                        :style="record.status === 'done' ? 'color: var(--color-neutral-400); text-decoration: line-through;' : 'color: var(--primary);'">{{ record.name }}</span>
                </template>
                <template v-else-if="column.dataIndex === 'priority'">
                  <span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[var(--radius-full)] font-medium"
                        :style="{ background: priorityCfg[record.priority]?.bg, color: priorityCfg[record.priority]?.color }">
                    <span class="w-2 h-2 rounded-full inline-block" :style="{ background: priorityCfg[record.priority]?.color }"></span>
                    {{ priorityCfg[record.priority]?.label }}
                  </span>
                </template>
                <template v-else-if="column.dataIndex === 'status'">
                  <span @click.stop="quickToggleStatus(record)"
                        class="inline-block text-[11px] px-2 py-0.5 rounded-[var(--radius-full)] font-medium cursor-pointer transition-colors"
                        :style="{ background: statusCfg[record.status]?.bg, color: statusCfg[record.status]?.color }"
                        :title="'当前: ' + statusCfg[record.status]?.label + ' 点击切换'">{{ statusCfg[record.status]?.label }}</span>
                </template>
                <template v-else-if="column.dataIndex === 'dueDate'">
                  <span class="text-caption whitespace-nowrap" style="color: var(--muted-foreground);">{{ formatDate(record.dueDate) }}</span>
                </template>
                <template v-else-if="column.dataIndex === 'latestFollowUp'">
                  <span class="text-caption whitespace-nowrap" style="color: var(--muted-foreground);">{{ getLatestFollowUp(record) }}</span>
                </template>
              </template>
            </a-table>
          </div>
        </div>
      </template>
    </div>

    <!-- 新建项目弹窗 -->
    <a-modal v-model:open="showNewProject" title="新建项目" width="400px"
             :footer="null" :maskClosable="true" @cancel="showNewProject = false"
             :destroyOnClose="true">
      <div class="py-2">
        <a-input v-model:value="newProjectName" placeholder="输入项目名称"
                 @pressEnter="onCreateProject" autofocus />
        <div class="flex justify-end gap-2 mt-4">
          <a-button @click="showNewProject = false">取消</a-button>
          <a-button type="primary" @click="onCreateProject">创建</a-button>
        </div>
      </div>
    </a-modal>

    <!-- 项目关闭/重开确认 -->
    <a-modal v-model:open="confirmProjectActionVisible" :title="confirmProjectAction?.action === 'close' ? '关闭项目' : '重新开启项目'" width="380px"
             :footer="null" :maskClosable="true" @cancel="confirmProjectAction = null">
      <p class="text-body mb-4" style="color: var(--muted-foreground);">
        {{ confirmProjectAction?.action === 'close' ? '关闭后项目将移至已关闭列表，任务仍可查看。确定关闭？' : '确定重新开启此项目？' }}
      </p>
      <div class="flex justify-end gap-2">
        <a-button @click="confirmProjectAction = null">取消</a-button>
        <a-button type="primary" @click="confirmProjectClose">确定</a-button>
      </div>
    </a-modal>

    <!-- 新建任务滑入面板 -->
    <Teleport to="body">
      <div v-if="showNewTask" class="fixed inset-0 z-40 flex" @keyup.esc="showNewTask = false">
        <div class="flex-1" style="background: rgba(0,0,0,0.3);" @click="showNewTask = false"></div>
        <div class="w-[420px] h-full flex flex-col animate-slide-in" style="background: var(--card); box-shadow: -8px 0 24px rgba(0,0,0,0.1);">
          <div class="flex items-start justify-between px-5 pt-5 pb-3 border-b shrink-0" style="border-color: var(--border);">
            <h2 class="text-h2">新建任务</h2>
            <a-button type="text" @click="showNewTask = false" class="shrink-0" style="color: var(--muted-foreground);">
              <template #icon><CloseOutlined /></template>
            </a-button>
          </div>
          <div class="flex-1 overflow-y-auto px-5 py-4 space-y-5">
            <!-- 任务名称 -->
            <div>
              <label class="text-caption font-medium uppercase mb-1.5 block">任务名称 *</label>
              <a-input v-model:value="newTaskForm.name" placeholder="输入任务名称"
                     @pressEnter="saveNewTask" autofocus />
            </div>
            <!-- 优先级 -->
            <div>
              <label class="text-caption font-medium uppercase mb-1.5 block">优先级</label>
              <div class="flex gap-2">
                <a-button v-for="pv in ['high','medium','low']" :key="pv"
                        @click="newTaskForm.priority = pv"
                        :type="newTaskForm.priority === pv ? 'primary' : 'default'"
                        size="small">
                  <span class="inline-block w-2 h-2 rounded-full mr-1 align-middle"
                        :style="{ background: priorityCfg[pv]?.color }"></span>
                  {{ priorityCfg[pv]?.label }}
                </a-button>
              </div>
            </div>
            <!-- 截止日期 -->
            <div>
              <label class="text-caption font-medium uppercase mb-1.5 block">截止日期</label>
              <a-input type="date" v-model:value="newTaskForm.dueDate" />
            </div>
            <!-- 描述 -->
            <div>
              <label class="text-caption font-medium uppercase mb-1.5 block">描述</label>
              <a-textarea v-model:value="newTaskForm.description" placeholder="添加任务描述..."
                         :rows="4" />
            </div>
          </div>
          <!-- 底部操作 -->
          <div class="px-5 py-3 border-t shrink-0 flex justify-end gap-2" style="border-color: var(--border);">
            <a-button @click="showNewTask = false">取消</a-button>
            <a-button type="primary" @click="saveNewTask">保存</a-button>
          </div>
        </div>
      </div>
    </Teleport>

    <!-- 任务详情滑入面板 -->
    <Teleport to="body">
      <div v-if="store.showDetail && store.activeTask" class="fixed inset-0 z-40 flex">
        <div class="flex-1" style="background: rgba(0,0,0,0.3);" @click="store.closeDetail"></div>
        <div class="w-[420px] h-full flex flex-col animate-slide-in" style="background: var(--card); box-shadow: -8px 0 24px rgba(0,0,0,0.1);">
          <div class="flex items-start justify-between px-5 pt-5 pb-3 border-b shrink-0" style="border-color: var(--border);">
            <a-input v-model:value="store.activeTask.name" variant="borderless" class="text-h2" style="color: var(--foreground); padding: 0;" />
            <a-button type="text" @click="store.closeDetail" class="shrink-0" style="color: var(--muted-foreground);">
              <template #icon><CloseOutlined /></template>
            </a-button>
          </div>
          <div class="flex items-center gap-2 px-5 py-3 border-b flex-wrap shrink-0" style="border-color: var(--border);">
            <a-button size="small"
                    @click="store.updateTaskField(store.activeTask.id, 'priority', cyclePriority(store.activeTask.priority))"
                    :style="{ background: priorityCfg[store.activeTask.priority]?.bg, color: priorityCfg[store.activeTask.priority]?.color, borderColor: 'transparent' }">
              {{ priorityCfg[store.activeTask.priority]?.label }}优先级
            </a-button>
            <a-button size="small"
                    @click="store.updateTaskField(store.activeTask.id, 'status', cycleStatus(store.activeTask.status))"
                    :style="{ background: statusCfg[store.activeTask.status]?.bg, color: statusCfg[store.activeTask.status]?.color, borderColor: 'transparent' }">
              {{ statusCfg[store.activeTask.status]?.label }}
            </a-button>
            <a-input type="date" size="small"
                   :value="store.activeTask.dueDate || ''"
                   @change="store.updateTaskField(store.activeTask.id, 'dueDate', ($event.target as HTMLInputElement).value || null)"
                   style="background: var(--muted); color: var(--muted-foreground); width: auto;" />
          </div>
          <div class="px-5 py-4 border-b shrink-0" style="border-color: var(--border);">
            <p class="text-caption font-medium uppercase mb-2">描述</p>
            <a-textarea v-model:value="store.activeTask.description"
                        :rows="3"
                        placeholder="添加任务描述..." />
          </div>
          <div class="flex-1 overflow-y-auto px-5 py-4">
            <p class="text-caption font-medium uppercase mb-2">跟进记录</p>
            <div v-if="!store.activeTask.followUps || store.activeTask.followUps.length === 0" class="text-caption py-4 text-center">暂无跟进记录</div>
            <div v-for="f in store.activeTask.followUps" :key="f.id" class="py-2 border-b last:border-b-0" style="border-color: var(--border);">
              <span class="text-caption font-medium">{{ f.date }}</span>
              <p class="text-body mt-0.5">{{ f.text }}</p>
            </div>
            <div class="flex gap-2 mt-3">
              <a-input v-model:value="followUpText" placeholder="添加跟进..."
                     @pressEnter="onAddFollowUp" />
              <a-button type="primary" @click="onAddFollowUp" size="small">添加</a-button>
            </div>
          </div>
          <!-- 底部：保存修改 + 删除（内联确认） -->
          <div class="px-5 py-3 border-t shrink-0 flex items-center justify-between" style="border-color: var(--border);">
            <div>
              <!-- 内联删除确认 -->
              <template v-if="confirmDeleteId === store.activeTask.id">
                <span class="text-sm mr-2" style="color: var(--muted-foreground);">确定删除？</span>
                <a-button type="link" danger @click="confirmDelete" size="small">确定</a-button>
                <a-button size="small" @click="cancelDelete($event)">取消</a-button>
              </template>
              <a-button v-else type="link" danger @click="requestDelete(store.activeTask.id, $event)" size="small">删除任务</a-button>
            </div>
            <a-button type="primary" @click="onDetailSave">保存修改</a-button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
@keyframes slideIn {
  from { transform: translateX(100%); }
  to { transform: translateX(0); }
}
.animate-slide-in {
  animation: slideIn 0.2s ease-out;
}

/* a-table row highlight */
.bg-row-active td {
  background-color: var(--color-primary-50) !important;
}
</style>
