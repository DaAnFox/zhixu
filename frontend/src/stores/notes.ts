import {defineStore} from 'pinia'
import {ref, computed} from 'vue'
import {
  CreateNotebook, ListNotebooks, UpdateNotebookStatus, RenameNotebook, DeleteNotebook,
  GetOrCreateDiary, UpdateDiary, ListDiariesByNotebook, ListDiariesByTag, ListDiaryDates,
  AddDiaryTag, RemoveDiaryTag, ListDiaryTags,
} from '../../wailsjs/go/main/App'
import type {data} from '../../wailsjs/go/models'

export const useNotesStore = defineStore('notes', () => {
  const notebooks = ref<data.Notebook[]>([])
  const activeNotebookId = ref<string | null>(null)
  const viewMode = ref<'calendar' | 'tag'>('calendar')

  // Calendar
  const currentDate = ref(new Date().toISOString().slice(0, 10))
  const diaryDates = ref<string[]>([])
  const currentDiary = ref<data.Diary | null>(null)

  // Tags
  const tags = ref<string[]>([])
  const selectedTag = ref<string | null>(null)
  const tagDiaries = ref<data.Diary[]>([])

  const activeNotebook = computed(() => notebooks.value.find(n => n.id === activeNotebookId.value) || null)
  const openNotebooks = computed(() => notebooks.value.filter(n => n.status === 'open'))
  const closedNotebooks = computed(() => notebooks.value.filter(n => n.status === 'closed'))

  // ── Notebook ──
  async function loadNotebooks() {
    const list = await ListNotebooks()
    notebooks.value = list || []
    if (!activeNotebookId.value && list.length > 0) {
      activeNotebookId.value = list[0].id
      await loadDiaryDates()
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

  function selectNotebook(id: string) {
    activeNotebookId.value = id
    loadDiaryDates()
    loadTags()
    loadDiary()
  }

  // ── Calendar ──
  async function loadDiaryDates() {
    if (!activeNotebookId.value) return
    const dates = await ListDiaryDates(activeNotebookId.value)
    diaryDates.value = dates || []
  }

  async function loadDiary() {
    if (!activeNotebookId.value) return
    const d = await GetOrCreateDiary(activeNotebookId.value, currentDate.value)
    currentDiary.value = d
  }

  async function selectDate(date: string) {
    currentDate.value = date
    await loadDiary()
  }

  async function updateDiaryField(field: string, value: any) {
    if (!currentDiary.value) return
    await UpdateDiary(currentDiary.value.id, {[field]: value})
    if (currentDiary.value) {
      (currentDiary.value as any)[field] = value
    }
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

  async function removeTag(name: string) {
    if (!activeNotebookId.value) return
    await RemoveDiaryTag(activeNotebookId.value, name)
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

  // ── View switch ──
  async function setViewMode(mode: 'calendar' | 'tag') {
    viewMode.value = mode
    if (mode === 'tag') {
      await loadTags()
      await selectTag(selectedTag.value || tags.value[0] || null)
    }
  }

  return {
    notebooks, activeNotebookId, viewMode, currentDate, diaryDates, currentDiary,
    tags, selectedTag, tagDiaries, activeNotebook, openNotebooks, closedNotebooks,
    loadNotebooks, addNotebook, renameNotebook, closeNotebook, reopenNotebook, selectNotebook,
    loadDiaryDates, loadDiary, selectDate, updateDiaryField,
    loadTags, addTag, removeTag, selectTag, setViewMode,
  }
})
