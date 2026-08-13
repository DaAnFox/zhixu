import {http} from './client'
import type {
  KnowledgeCategory,
  KnowledgeDocument,
  KnowledgeBook,
  QuickAccessItem,
  TrashPage,
  KnowledgeSummary,
} from '../types/models'

export const ListKnowledgeCategories = (book: KnowledgeBook = 'work') =>
  http.get<never, {data: KnowledgeCategory[]}>('/knowledge/categories', {params: {book}}).then(r => r.data)
export const ListAllKnowledgeDocuments = (book: KnowledgeBook = 'work') =>
  http.get<never, {data: KnowledgeDocument[]}>('/knowledge/documents', {params: {book}}).then(r => r.data)
export const GetKnowledgeDocument = (id: string) =>
  http.get<never, {data: KnowledgeDocument}>(`/knowledge/documents/${id}`).then(r => r.data)
export const CreateKnowledgeCategory = (name: string, parentId: string | null, book: KnowledgeBook) =>
  http.post<never, {data: KnowledgeCategory}>('/knowledge/categories', {name, parentId, book}).then(r => r.data)
export const RenameKnowledgeCategory = (id: string, name: string) =>
  http.patch(`/knowledge/categories/${id}`, {name})
export const MoveKnowledgeCategory = (id: string, parentId: string | null) =>
  http.patch(`/knowledge/categories/${id}`, {parentId})
export const DeleteKnowledgeCategory = (id: string) =>
  http.delete(`/knowledge/categories/${id}`)
export const CreateKnowledgeDocument = (categoryId: string, title: string) =>
  http.post<never, {data: KnowledgeDocument}>('/knowledge/documents', {categoryId, title}).then(r => r.data)
export const UpdateKnowledgeDocument = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/knowledge/documents/${id}`, {updates})
export const DeleteKnowledgeDocument = (id: string) =>
  http.delete(`/knowledge/documents/${id}`)

export const ReorderTree = (payload: {book: KnowledgeBook; parentId: string; categoryId: string; ids: string[]}) =>
  http.patch('/knowledge/tree/order', payload)
export const ArchiveItems = (ids: string[], archived: boolean) =>
  http.patch('/knowledge/items/archive', {ids, archived})
export const RestoreTrashItems = (ids: string[]) =>
  http.post('/knowledge/trash/restore', {ids})
export const PurgeTrashItems = (ids: string[]) =>
  http.delete('/knowledge/trash/items', {data: {ids}})
export const EmptyTrash = (book: KnowledgeBook) =>
  http.delete('/knowledge/trash/empty', {params: {book}})
export const ListTrashItems = (book: KnowledgeBook, page: number, pageSize = 20, keyword = '') =>
  http.get<never, {data: TrashPage}>('/knowledge/trash', {params: {book, page, pageSize, keyword}}).then(r => r.data)
export const ListArchiveItems = (book: KnowledgeBook, page: number, pageSize = 20, keyword = '') =>
  http.get<never, {data: TrashPage}>('/knowledge/archive', {params: {book, page, pageSize, keyword}}).then(r => r.data)
export const GetKnowledgeSummary = (book: KnowledgeBook) =>
  http.get<never, {data: KnowledgeSummary}>('/knowledge/summary', {params: {book}}).then(r => r.data)
export const ListQuickAccess = (book: KnowledgeBook) =>
  http.get<never, {data: QuickAccessItem[]}>('/knowledge/quick-access', {params: {book}}).then(r => r.data)
export const AddQuickAccess = (book: KnowledgeBook, docId: string) =>
  http.post('/knowledge/quick-access', {docId}, {params: {book}})
export const RemoveQuickAccess = (book: KnowledgeBook, docId: string) =>
  http.delete(`/knowledge/quick-access/${docId}`, {params: {book}})
