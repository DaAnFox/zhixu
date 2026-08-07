import {http} from './client'

export const ToggleWindow = () => http.post('/window/open')
export const SetWindowHotkey = (keys: string[]) => http.post('/window/hotkey', {keys})

export const importFile = (file: File) => {
  const fd = new FormData()
  fd.append('file', file)
  return http.post<never, {data: {text: string}}>('/files/import', fd).then(r => r.data.text)
}

export const exportWord = (docId: string) =>
  http.get(`/files/export-word/${docId}`, {responseType: 'blob'}).then((r: any) => {
    const url = URL.createObjectURL(r as Blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${docId}.docx`
    a.click()
    URL.revokeObjectURL(url)
  })

export const backupData = () =>
  http.post<never, {data: {path: string; size: number; at: string}}>('/files/backup').then(r => r.data)
