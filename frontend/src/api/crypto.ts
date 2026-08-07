import {http} from './client'

export interface CryptoStatus {
  enabled: boolean
  mode: 'password' | 'auto' | ''
  unlocked: boolean
}

export const getCryptoStatus = () => http.get<never, {data: CryptoStatus}>('/crypto/status').then(r => r.data)
export const unlock = (password: string) =>
  http.post<never, {data: CryptoStatus}>('/crypto/unlock', {password}).then(r => r.data)
export const enableEncryption = (mode: string, password: string) =>
  http.post<never, {data: CryptoStatus}>('/crypto/enable', {mode, password}).then(r => r.data)
