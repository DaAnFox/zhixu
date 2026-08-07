import {http} from './client'
import type {Project, Task, FollowUp} from '../types/models'

export const ListProjects = () => http.get<never, {data: Project[]}>('/projects').then(r => r.data)
export const CreateProject = (name: string) =>
  http.post<never, {data: Project}>('/projects', {name}).then(r => r.data)
export const UpdateProjectStatus = (id: string, status: string) =>
  http.patch(`/projects/${id}`, {status})
export const RenameProject = (id: string, name: string) =>
  http.patch(`/projects/${id}`, {name})
export const DeleteProject = (id: string) => http.delete(`/projects/${id}`)

export const ListTasks = (projectId: string) =>
  http.get<never, {data: Task[]}>(`/projects/${projectId}/tasks`).then(r => r.data)
export const CreateTask = (projectId: string, name: string) =>
  http.post<never, {data: Task}>('/tasks', {projectId, name}).then(r => r.data)
export const UpdateTask = (id: string, updates: Record<string, unknown>) =>
  http.patch(`/tasks/${id}`, {updates})
export const DeleteTask = (id: string) => http.delete(`/tasks/${id}`)
export const AddFollowUp = (taskId: string, date: string, text: string) =>
  http.post<never, {data: FollowUp}>(`/tasks/${taskId}/follow-ups`, {date, text}).then(r => r.data)
