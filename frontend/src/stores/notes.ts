import {defineStore} from 'pinia'
import {ref, computed} from 'vue'
import {
  CreateNotebook, ListNotebooks, UpdateNotebookStatus, RenameNotebook, DeleteNotebook,
  FindDiary, CreateDiary, UpdateDiary, ListDiariesByNotebook, ListDiariesByTag,
  DeleteDiary,
  AddDiaryTag, RemoveDiaryTag, ListDiaryTags,
} from '../../wailsjs/go/main/App'
import type {data} from '../../wailsjs/go/models'

/**
 * 判断日记是否为空：判空唯一标准是正文（content）剥离 HTML 后无可见字符。
 * 标题不参与判空（只有标题没有正文视为空）。
 * 标签不参与判空（带标签但正文空仍视为空）。
 */
export function isEmptyDiary(d: data.Diary): boolean {
  const tmp = document.createElement('div')
  tmp.innerHTML = d.content || ''
  return !(tmp.textContent || '').trim()
}

/**
 * 判断日记是否应在日期树/标签树上显示：
 * - 非空日记（有正文）始终显示；
 * - 空日记只有「今天」（today 传入的系统日期）显示，其他日期的空日记不显示。
 */
export function shouldShowDiaryOnTree(d: data.Diary, today: string): boolean {
  return !isEmptyDiary(d) || d.date === today
}

export const useNotesStore = defineStore('notes', () => {
  const notebooks = ref<data.Notebook[]>([])
  const activeNotebookId = ref<string | null>(null)

  // 固定三个账本（PRD：工作/学习/生活，不允许新增）
  const LEDGER_NAMES = ['工作', '学习', '生活']
  const ledgers = computed(() =>
    LEDGER_NAMES
      .map(name => notebooks.value.find(n => n.name === name))
      .filter((n): n is data.Notebook => !!n)
  )

  // Calendar
  /** 系统当前日期（YYYY-MM-DD，与日历/树过滤的"今天"口径一致） */
  const todayStr = new Date().toISOString().slice(0, 10)
  const currentDate = ref(todayStr)
  const currentDiary = ref<data.Diary | null>(null)

  // Tags
  const tags = ref<string[]>([])
  const selectedTag = ref<string | null>(null)
  const tagDiaries = ref<data.Diary[]>([])

  // 全量日记（搜索 / 树模式数据源，已过滤空日记）
  const allDiaries = ref<data.Diary[]>([])

  // diaryDates 从 allDiaries（已过滤空日记）派生，避免重复全量查询
  // 自动跟随 allDiaries 变化，调用处无需手动刷新
  const diaryDates = computed(() =>
    allDiaries.value.map(d => d.date).sort((a, b) => (a < b ? -1 : 1))
  )

  const activeNotebook = computed(() => notebooks.value.find(n => n.id === activeNotebookId.value) || null)
  const openNotebooks = computed(() => notebooks.value.filter(n => n.status === 'open'))
  const closedNotebooks = computed(() => notebooks.value.filter(n => n.status === 'closed'))

  // ── Notebook ──
  async function loadNotebooks() {
    const list = await ListNotebooks()
    notebooks.value = list || []
    // 清理额外笔记本：只保留 工作/学习/生活 三个账本（DeleteNotebook 级联删日记与标签）
    const extra = notebooks.value.filter(n => !LEDGER_NAMES.includes(n.name))
    for (const n of extra) {
      await DeleteNotebook(n.id)
    }
    if (extra.length > 0) {
      notebooks.value = notebooks.value.filter(n => LEDGER_NAMES.includes(n.name))
    }
    // 确保 工作/学习/生活 三个账本存在（缺失则自动创建，真实环境由 seed 提供）
    for (const name of LEDGER_NAMES) {
      if (!notebooks.value.some(n => n.name === name)) {
        const nb = await CreateNotebook(name)
        if (nb) notebooks.value.push(nb)
      }
    }
    if (!activeNotebookId.value && list.length > 0) {
      activeNotebookId.value = list[0].id
      await loadAllDiaries()   // diaryDates 由 computed 自动派生
    }
  }

  async function addNotebook(name: string) {
    const n = await CreateNotebook(name)
    if (n) {
      notebooks.value.push(n)
      activeNotebookId.value = n.id
    }
  }

  async function renameNotebook(id: string, name: string) {
    await RenameNotebook(id, name)
    const n = notebooks.value.find(x => x.id === id)
    if (n) n.name = name
  }

  async function closeNotebook(id: string) {
    await UpdateNotebookStatus(id, 'closed')
    const n = notebooks.value.find(x => x.id === id)
    if (n) n.status = 'closed'
  }

  async function reopenNotebook(id: string) {
    await UpdateNotebookStatus(id, 'open')
    const n = notebooks.value.find(x => x.id === id)
    if (n) n.status = 'open'
  }

  // 切换序号：selectNotebook 是异步流程，快速来回切换账本时后完成的旧调用
  // 可能覆盖新账本的 currentDiary/allDiaries，造成"数据串台"。
  // 每次切换递增序号，异步恢复后校验：过期结果直接丢弃（同 KnowledgeBase.vue 思路）。
  let notebookSwitchSeq = 0

  async function selectNotebook(id: string) {
    const seq = ++notebookSwitchSeq
    activeNotebookId.value = id
    await loadTags()
    if (seq !== notebookSwitchSeq) return
    await loadDiary()
    if (seq !== notebookSwitchSeq) return
    await loadAllDiaries()
  }

  // ── Calendar ──
  async function loadDiary() {
    if (!activeNotebookId.value) return
    // 只查询，不自动创建空日记
    const d = await FindDiary(activeNotebookId.value, currentDate.value)
    currentDiary.value = d || null
  }

  /**
   * 确保指定日期有日记记录：
   * - 已有日记（含空日记）→ 直接返回
   * - 无日记 → 创建空日记（支持补写历史日期）
   * 用于 onMounted（今天）和点击日历历史日期。
   */
  async function ensureDiaryForDate(date: string): Promise<data.Diary | null> {
    if (!activeNotebookId.value) return null
    currentDate.value = date
    const existing = await FindDiary(activeNotebookId.value, date)
    if (existing) {
      currentDiary.value = existing
      return existing
    }
    const d = await CreateDiary(activeNotebookId.value, date, '')
    if (d) {
      currentDiary.value = d
      // 今天的空日志要显示在树上：若创建的是今天，补入 allDiaries（computed 自动更新 diaryDates）
      // 历史日期的空日志不显示，无需刷新
      if (date === todayStr && !allDiaries.value.some(x => x.id === d.id)) {
        allDiaries.value.push(d)
        allDiaries.value.sort((a, b) => (a.date > b.date ? -1 : 1))
      }
    }
    return d
  }

  /** 进入日志模块时确保今天有日记（无则创建空日记） */
  async function ensureTodayDiary(): Promise<void> {
    const today = new Date().toISOString().slice(0, 10)
    await ensureDiaryForDate(today)
  }

  /**
   * 确保当前日期有日记记录（用户输入内容时调用）。
   * 若已有日记直接返回；若没有则创建一篇新日记。
   */
  async function ensureDiary(): Promise<data.Diary | null> {
    if (!activeNotebookId.value) return null
    if (currentDiary.value) return currentDiary.value
    const d = await CreateDiary(activeNotebookId.value, currentDate.value, '')
    if (d) {
      currentDiary.value = d
      // 新日记创建后刷新全量日记（含空日记会被过滤），diaryDates 由 computed 自动派生
      await loadAllDiaries()
    }
    return d
  }

  /** 加载当前笔记本全部日记（按日期倒序；空日记仅今天保留显示，diaryDates 由 computed 派生） */
  async function loadAllDiaries() {
    if (!activeNotebookId.value) return
    const list = await ListDiariesByNotebook(activeNotebookId.value)
    allDiaries.value = (list || [])
      .filter(d => shouldShowDiaryOnTree(d, todayStr))
      .sort((a, b) => (a.date > b.date ? -1 : 1))
  }

  async function selectDate(date: string) {
    await ensureDiaryForDate(date)
  }

  async function updateDiaryField(field: string, value: any) {
    const diary = currentDiary.value
    if (!diary) return
    await UpdateDiary(diary.id, {[field]: value})
    ;(diary as any)[field] = value
    // 同步全量日记（左侧日期树/标签树数据源），保证标题等修改即时反映
    const inAll = allDiaries.value.find(d => d.id === diary.id)
    if (inAll) {
      (inAll as any)[field] = value
    }
  }

  /**
   * 按指定 id 保存日记内容（防抖 flush 专用）。
   * 不读 currentDiary：失焦/切换日记后 currentDiary 可能已指向新日记，
   * 此时落盘旧日记必须用快照里的 diaryId，否则会写错对象。
   */
  async function saveDiaryContent(diaryId: string, content: string) {
    await UpdateDiary(diaryId, { content })
    // Go 侧规则：内容为空时历史日记删除、今天日记保留空记录；
    // 前端需同步清理/保留 allDiaries
    const tmp = document.createElement('div')
    tmp.innerHTML = content
    const plainText = (tmp.textContent || '').trim()
    if (!plainText) {
      // 找到该日记的日期：优先 currentDiary，其次 allDiaries
      const target = (currentDiary.value?.id === diaryId)
        ? currentDiary.value
        : allDiaries.value.find(d => d.id === diaryId)
      const date = target?.date
      if (date && date === todayStr) {
        // 今天的空日记保留：清空 content，保留在 allDiaries
        if (currentDiary.value?.id === diaryId) {
          currentDiary.value = { ...currentDiary.value, content: '' }
        }
        const inAll = allDiaries.value.find(d => d.id === diaryId)
        if (inAll) inAll.content = ''
      } else {
        if (currentDiary.value?.id === diaryId) {
          currentDiary.value = null
        }
        allDiaries.value = allDiaries.value.filter(d => d.id !== diaryId)
      }
      // diaryDates 由 computed 自动派生，无需手动刷新
      return
    }
    const diary = currentDiary.value
    if (diary && diary.id === diaryId) {
      diary.content = content
    }
    const inAll = allDiaries.value.find(d => d.id === diaryId)
    if (inAll) {
      // 已存在：只更新内容
      inAll.content = content
    } else {
      // 首次写入内容：空日记被过滤掉了，需要添加回来
      // 优先用 currentDiary；若日记已切换则重新加载全量
      if (currentDiary.value?.id === diaryId) {
        allDiaries.value.push({ ...currentDiary.value, content })
        allDiaries.value.sort((a, b) => (a.date > b.date ? -1 : 1))
      } else {
        await loadAllDiaries()
      }
    }
  }

  /** 物理删除单篇日记，删除后刷新标签/全量树（diaryDates 由 computed 派生） */
  async function removeDiary(id: string) {
    await DeleteDiary(id)
    allDiaries.value = allDiaries.value.filter(d => d.id !== id)
    // 删除的是当前编辑的日记：清空 currentDiary，编辑器 v-if 失效回到空态。
    // 不调用 loadDiary() —— 空日记不应自动创建，用户重新输入内容时才创建。
    if (currentDiary.value?.id === id) {
      currentDiary.value = null
    }
    await loadTags()
    await loadAllDiaries()
  }

  // ── Tags ──
  async function loadTags() {
    if (!activeNotebookId.value) return
    const list = await ListDiaryTags(activeNotebookId.value)
    tags.value = list || []
  }

  async function addTag(name: string) {
    if (!activeNotebookId.value) return
    await AddDiaryTag(activeNotebookId.value, name)
    await loadTags()
  }

  /** 重命名标签：更新标签表 + 所有引用该标签的日记 */
  async function renameTag(oldTag: string, newTag: string) {
    if (!activeNotebookId.value) return
    const clean = newTag.trim()
    if (!clean || clean === oldTag) return
    await RemoveDiaryTag(activeNotebookId.value, oldTag)
    await AddDiaryTag(activeNotebookId.value, clean)
    for (const d of allDiaries.value) {
      if ((d.tags || []).includes(oldTag)) {
        const tags = [...(d.tags || [])].filter(t => t !== oldTag)
        if (!tags.includes(clean)) tags.push(clean)
        tags.sort()
        await UpdateDiary(d.id, {tags})
        d.tags = tags
        if (currentDiary.value?.id === d.id) currentDiary.value.tags = tags
      }
    }
    await loadTags()
  }

  /** 删除标签：删除标签表 + 从所有引用日记中移除 */
  async function removeTag(name: string) {
    if (!activeNotebookId.value) return
    await RemoveDiaryTag(activeNotebookId.value, name)
    for (const d of allDiaries.value) {
      if ((d.tags || []).includes(name)) {
        const tags = (d.tags || []).filter(t => t !== name)
        await UpdateDiary(d.id, {tags})
        d.tags = tags
        if (currentDiary.value?.id === d.id) currentDiary.value.tags = tags
      }
    }
    await loadTags()
  }

  async function selectTag(name: string | null) {
    selectedTag.value = name
    if (!name || !activeNotebookId.value) {
      tagDiaries.value = []
      return
    }
    const list = await ListDiariesByTag(activeNotebookId.value, name)
    tagDiaries.value = list || []
  }

  return {
    notebooks, ledgers, activeNotebookId, currentDate, diaryDates, currentDiary,
    tags, selectedTag, tagDiaries, allDiaries, activeNotebook, openNotebooks, closedNotebooks,
    loadNotebooks, addNotebook, renameNotebook, closeNotebook, reopenNotebook, selectNotebook,
    loadDiary, ensureDiary, ensureDiaryForDate, ensureTodayDiary, loadAllDiaries,
    selectDate, updateDiaryField, saveDiaryContent, removeDiary,
    loadTags, addTag, renameTag, removeTag, selectTag,
  }
})
