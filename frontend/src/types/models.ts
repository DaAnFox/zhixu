// 前端数据模型(与 data/models.go 的 json tag 对齐)

export interface Project {
  id: string
  name: string
  status: 'active' | 'achieved' | 'closed'
  createdAt: string
  sortOrder: number
}

export interface FollowUp {
  id: string
  date: string
  text: string
}

export interface Task {
  id: string
  projectId: string
  name: string
  priority: 'high' | 'medium' | 'low'
  status: 'todo' | 'in_progress' | 'done' | 'paused' | 'abandoned'
  dueDate: string | null
  description: string
  assignee: string | null
  followUps: FollowUp[]
  createdAt: string
  updatedAt: string
}

export interface Notebook {
  id: string
  name: string
  status: 'open' | 'closed'
  createdAt: string
  sortOrder: number
}

export interface Diary {
  id: string
  notebookId: string
  date: string
  title: string
  weather: string | null
  mood: string | null
  content: string
  tags: string[]
  createdAt: string
  updatedAt: string
}

export interface KnowledgeCategory {
  id: string
  name: string
  parentId: string | null
  level: number
  sortOrder: number
}

export interface KnowledgeDocument {
  id: string
  categoryId: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
}

export interface Backlink {
  sourceDocId: string
  targetDocId: string
  context: string
  sourceTitle: string
}
