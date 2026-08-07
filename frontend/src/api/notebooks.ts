import {http} from './client'
import type {Notebook} from '../types/models'

export const ListNotebooks = () => http.get<never, {data: Notebook[]}>('/notebooks').then(r => r.data)
export const CreateNotebook = (name: string) =>
  http.post<never, {data: Notebook}>('/notebooks', {name}).then(r => r.data)
export const UpdateNotebookStatus = (id: string, status: string) =>
  http.patch(`/notebooks/${id}`, {status})
export const RenameNotebook = (id: string, name: string) =>
  http.patch(`/notebooks/${id}`, {name})
export const DeleteNotebook = (id: string) => http.delete(`/notebooks/${id}`)
