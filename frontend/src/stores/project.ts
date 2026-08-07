import {defineStore} from 'pinia'
import {ref, computed} from 'vue'
import {
  CreateProject, ListProjects, UpdateProjectStatus, RenameProject, DeleteProject,
  CreateTask, ListTasks, UpdateTask, DeleteTask, AddFollowUp,
} from '../api/projects'
import type {Project, Task} from '../types/models'

export const useProjectStore = defineStore('project', () => {
  // 项目列表
  const projects = ref<Project[]>([])
  const activeProjectId = ref<string | null>(null)

  // 全部项目任务（PRD：侧边栏计数 + 跨项目视图）
  const allTasks = ref<Task[]>([])
  const activeTaskId = ref<string | null>(null)

  // PRD 视图模式：project | today | week | inbox | completed | abandoned | paused
  const view = ref<string>('project')
  const searchQuery = ref<string>('')

  // 详情面板
  const showDetail = ref(false)

  // ── 计算属性 ──
  const activeProject = computed(() => projects.value.find(p => p.id === activeProjectId.value) || null)
  const activeTask = computed(() => allTasks.value.find(t => t.id === activeTaskId.value) || null)

  /** 侧边栏各视图计数（PRD：今天/最近7天/收集箱/已完成/已放弃/暂停中） */
  const viewCounts = computed(() => {
    const today = new Date().toISOString().slice(0, 10)
    const end = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10)
    const ts = allTasks.value
    const pid = activeProjectId.value
    return {
      today: ts.filter(t => t.status === 'todo' && t.dueDate === today).length,
      week: ts.filter(t => t.status === 'todo' && !!t.dueDate && t.dueDate >= today && t.dueDate <= end).length,
      inbox: ts.filter(t => t.status === 'todo' && !t.dueDate).length,
      completed: ts.filter(t => t.status === 'done' && t.projectId === pid).length,
      abandoned: ts.filter(t => t.status === 'abandoned' && t.projectId === pid).length,
      paused: ts.filter(t => t.status === 'paused' && t.projectId === pid).length,
    }
  })

  /** 各项目任务总数（项目管理弹窗） */
  const projectTaskCounts = computed(() => {
    const counts: Record<string, number> = {}
    for (const p of projects.value) {
      counts[p.id] = allTasks.value.filter(t => t.projectId === p.id).length
    }
    return counts
  })

  /** 项目待办任务数（侧边栏项目行） */
  function projectTodoCount(id: string): number {
    return allTasks.value.filter(t => t.projectId === id && t.status === 'todo').length
  }

  /** 主区任务列表：PRD 视图规则 + 搜索 */
  const filteredTasks = computed(() => {
    const today = new Date().toISOString().slice(0, 10)
    const end = new Date(Date.now() + 6 * 86400000).toISOString().slice(0, 10)
    let list = allTasks.value
    const pid = activeProjectId.value
    if (view.value === 'project') {
      list = list.filter(t => t.projectId === activeProjectId.value && t.status === 'todo')
    } else if (view.value === 'today') {
      list = list.filter(t => t.status === 'todo' && t.dueDate === today)
    } else if (view.value === 'week') {
      list = list.filter(t => t.status === 'todo' && !!t.dueDate && t.dueDate >= today && t.dueDate <= end)
    } else if (view.value === 'inbox') {
      list = list.filter(t => t.status === 'todo' && !t.dueDate)
    } else if (view.value === 'completed') {
      list = list.filter(t => t.status === 'done' && t.projectId === pid)
    } else if (view.value === 'abandoned') {
      list = list.filter(t => t.status === 'abandoned' && t.projectId === pid)
    } else if (view.value === 'paused') {
      list = list.filter(t => t.status === 'paused' && t.projectId === pid)
    }
    const q = searchQuery.value.trim().toLowerCase()
    if (q) {
      list = list.filter(t =>
        t.name.toLowerCase().includes(q) ||
        (t.assignee || '').toLowerCase().includes(q) ||
        (t.dueDate || '').toLowerCase().includes(q)
      )
    }
    return [...list].sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1))
  })

  // ── 项目操作 ──
  async function loadProjects() {
    const list = await ListProjects()
    projects.value = list || []
    if (!activeProjectId.value && list.length > 0) {
      activeProjectId.value = list[0].id
    }
    await loadAllTasks()
  }

  /** 加载全部项目任务 */
  async function loadAllTasks() {
    const list: Task[] = []
    for (const p of projects.value) {
      const ts = await ListTasks(p.id)
      if (ts) list.push(...ts)
    }
    allTasks.value = list
  }

  async function addProject(name: string) {
    const p = await CreateProject(name)
    if (p) {
      projects.value.push(p)
      activeProjectId.value = p.id
      view.value = 'project'
      await loadAllTasks()
    }
  }

  async function updateProjectStatus(id: string, status: Project['status']) {
    await UpdateProjectStatus(id, status)
    const p = projects.value.find(x => x.id === id)
    if (p) p.status = status
  }

  async function renameProject(id: string, name: string) {
    await RenameProject(id, name)
    const p = projects.value.find(x => x.id === id)
    if (p) p.name = name
  }

  async function removeProject(id: string) {
    await DeleteProject(id)
    projects.value = projects.value.filter(p => p.id !== id)
    allTasks.value = allTasks.value.filter(t => t.projectId !== id)
    if (activeProjectId.value === id) {
      activeProjectId.value = projects.value[0]?.id || null
      view.value = 'project'
    }
  }

  function selectProject(id: string) {
    activeProjectId.value = id
    view.value = 'project'
    searchQuery.value = ''
  }

  /** PRD 视图切换（侧边栏） */
  function selectView(v: string) {
    view.value = v
    searchQuery.value = ''
  }

  function setSearch(q: string) {
    searchQuery.value = q
  }

  // ── 任务操作 ──
  async function addTask(name: string = '新任务') {
    if (!activeProjectId.value) return
    const t = await CreateTask(activeProjectId.value, name)
    if (t) {
      allTasks.value.push(t)
    }
  }

  async function updateTaskField(id: string, field: string, value: any) {
    await UpdateTask(id, {[field]: value})
    const t = allTasks.value.find(x => x.id === id)
    if (t) {
      (t as any)[field] = value
    }
  }

  async function removeTask(id: string) {
    await DeleteTask(id)
    allTasks.value = allTasks.value.filter(t => t.id !== id)
    if (activeTaskId.value === id) {
      activeTaskId.value = null
      showDetail.value = false
    }
  }

  // ── 跟进记录 ──
  async function addFollowUp(taskId: string, text: string) {
    // 记录精确到秒的本地时间(YYYY-MM-DD HH:mm:ss),列表按时间倒序展示
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`
    const f = await AddFollowUp(taskId, ts, text)
    if (f) {
      const t = allTasks.value.find(x => x.id === taskId)
      if (t) {
        t.followUps = [f, ...(t.followUps || [])]
      }
    }
  }

  // ── 详情面板 ──
  function openDetail(taskId: string) {
    activeTaskId.value = taskId
    showDetail.value = true
  }

  function closeDetail() {
    showDetail.value = false
    activeTaskId.value = null
  }

  return {
    projects, activeProjectId, allTasks, activeTaskId, view, searchQuery,
    showDetail, activeProject, activeTask, filteredTasks, viewCounts, projectTaskCounts, projectTodoCount,
    loadProjects, loadAllTasks, addProject, updateProjectStatus, renameProject, removeProject,
    selectProject, selectView, setSearch,
    addTask, updateTaskField, removeTask,
    addFollowUp,
    openDetail, closeDetail,
  }
})
