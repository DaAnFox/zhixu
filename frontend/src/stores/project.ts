import {defineStore} from 'pinia'
import {ref, computed} from 'vue'
import {CreateProject, ListProjects, UpdateProjectStatus, RenameProject, DeleteProject} from '../../wailsjs/go/main/App'
import {CreateTask, ListTasks, UpdateTask, DeleteTask} from '../../wailsjs/go/main/App'
import {AddFollowUp} from '../../wailsjs/go/main/App'
import type {data} from '../../wailsjs/go/models'

export const useProjectStore = defineStore('project', () => {
  // 项目列表
  const projects = ref<data.Project[]>([])
  const activeProjectId = ref<string | null>(null)

  // 当前项目的任务列表
  const tasks = ref<data.Task[]>([])
  const activeTaskId = ref<string | null>(null)

  // 筛选
  const statusFilter = ref<string>('all')

  // 详情面板
  const showDetail = ref(false)

  // ── 计算属性 ──
  const activeProject = computed(() => projects.value.find(p => p.id === activeProjectId.value) || null)
  const activeTask = computed(() => tasks.value.find(t => t.id === activeTaskId.value) || null)

  const filteredTasks = computed(() => {
    if (statusFilter.value === 'all') return tasks.value
    const map: Record<string, string> = {todo: '待办', in_progress: '进行中', done: '已完成'}
    return tasks.value.filter(t => map[t.status] === statusFilter.value)
  })

  // ── 项目操作 ──
  async function loadProjects() {
    const list = await ListProjects()
    projects.value = list || []
    if (!activeProjectId.value && list.length > 0) {
      activeProjectId.value = list[0].id
    }
  }

  async function addProject(name: string) {
    const p = await CreateProject(name)
    if (p) {
      projects.value.push(p)
      activeProjectId.value = p.id
      await loadTasks()
    }
  }

  async function updateProjectStatus(id: string, status: string) {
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
    if (activeProjectId.value === id) {
      activeProjectId.value = projects.value[0]?.id || null
      await loadTasks()
    }
  }

  function selectProject(id: string) {
    activeProjectId.value = id
    loadTasks()
  }

  // ── 任务操作 ──
  async function loadTasks() {
    if (!activeProjectId.value) {
      tasks.value = []
      return
    }
    const list = await ListTasks(activeProjectId.value)
    tasks.value = list || []
  }

  async function addTask(name: string = '新任务') {
    if (!activeProjectId.value) return
    const t = await CreateTask(activeProjectId.value, name)
    if (t) {
      tasks.value.push(t)
    }
  }

  async function updateTaskField(id: string, field: string, value: any) {
    await UpdateTask(id, {[field]: value})
    const t = tasks.value.find(x => x.id === id)
    if (t) {
      (t as any)[field] = value
    }
  }

  async function removeTask(id: string) {
    await DeleteTask(id)
    tasks.value = tasks.value.filter(t => t.id !== id)
    if (activeTaskId.value === id) {
      activeTaskId.value = null
      showDetail.value = false
    }
  }

  // ── 跟进记录 ──
  async function addFollowUp(taskId: string, text: string) {
    const today = new Date().toISOString().slice(0, 10)
    const f = await AddFollowUp(taskId, today, text)
    if (f) {
      const t = tasks.value.find(x => x.id === taskId)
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
    projects, activeProjectId, tasks, activeTaskId,
    statusFilter, showDetail, activeProject, activeTask, filteredTasks,
    loadProjects, addProject, updateProjectStatus, renameProject, removeProject, selectProject,
    loadTasks, addTask, updateTaskField, removeTask,
    addFollowUp,
    openDetail, closeDetail,
  }
})
