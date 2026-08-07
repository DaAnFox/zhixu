import {http} from './client'
import type {KnowledgeCategory, KnowledgeDocument} from '../types/models'

export const ListKnowledgeCategories = () =>
  http.get<never, {data: KnowledgeCategory[]}>('/knowledge/categories').then(r => r.data)
export const ListAllKnowledgeDocuments = () =>
  http.get<never, {data: KnowledgeDocument[]}>('/knowledge/documents').then(r => r.data)
export const GetKnowledgeDocument = (id: string) =>
  http.get<never, {data: KnowledgeDocument}>(`/knowledge/documents/${id}`).then(r => r.data)
export const CreateKnowledgeCategory = (name: string, parentId: string | null) =>
  http.post<never, {data: KnowledgeCategory}>('/knowledge/categories', {name, parentId}).then(r => r.data)
export const RenameKnowledgeCategory = (id: string, name: string) =>
  http.patch(`/knowledge/categories/${id}`, {name})
export const DeleteKnowledgeCategory = (id: string) =>
  http.delete(`/knowledge/categories/${id}`)
export const CreateKnowledgeDocument = (categoryId: string, title: string) =>
  http.post<never, {data: KnowledgeDocument}>('/knowledge/documents', {categoryId, title}).then(r => r.data)
export const UpdateKnowledgeDocument = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/knowledge/documents/${id}`, {updates})
export const DeleteKnowledgeDocument = (id: string) =>
  http.delete(`/knowledge/documents/${id}`)

export interface SearchResult {
  docType: 'knowledge' | 'diary'
  docId: string
  title: string
  snippet: string
}

export const searchAll = (q: string) =>
  http.get<never, {data: SearchResult[]}>('/search', {params: {q}}).then(r => r.data)
