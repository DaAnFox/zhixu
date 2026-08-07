import {http} from './client'
import type {Diary} from '../types/models'

export const FindDiary = (notebookId: string, date: string) =>
  http.get<never, {data: Diary | null}>(`/notebooks/${notebookId}/diaries/${date}`).then(r => r.data)
export const GetDiary = (id: string) =>
  http.get<never, {data: Diary}>(`/diaries/${id}`).then(r => r.data)
export const CreateDiary = (notebookId: string, date: string, title: string) =>
  http.post<never, {data: Diary}>('/diaries', {notebookId, date, title}).then(r => r.data)
export const UpdateDiary = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/diaries/${id}`, {updates})
export const ListDiariesByNotebook = (notebookId: string) =>
  http.get<never, {data: Diary[]}>(`/notebooks/${notebookId}/diaries`).then(r => r.data)
export const ListDiariesByTag = (notebookId: string, tag: string) =>
  http.get<never, {data: Diary[]}>(`/notebooks/${notebookId}/diaries`, {params: {tag}}).then(r => r.data)
export const ListDiaryDates = (notebookId: string) =>
  http.get<never, {data: string[]}>(`/notebooks/${notebookId}/diary-dates`).then(r => r.data)
export const DeleteDiary = (id: string) => http.delete(`/diaries/${id}`)
export const AddDiaryTag = (notebookId: string, name: string) =>
  http.post(`/notebooks/${notebookId}/tags`, {name})
export const RemoveDiaryTag = (notebookId: string, name: string) =>
  http.delete(`/notebooks/${notebookId}/tags/${encodeURIComponent(name)}`)
export const ListDiaryTags = (notebookId: string) =>
  http.get<never, {data: string[]}>(`/notebooks/${notebookId}/tags`).then(r => r.data)
