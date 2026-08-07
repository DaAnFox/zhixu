import {http} from './client'

export const GetSetting = (key: string) =>
  http.get<never, {data: {key: string; value: string}}>(`/settings/${key}`).then(r => r.data.value)
export const SetSetting = (key: string, value: string) =>
  http.put(`/settings/${key}`, {value}).then(() => undefined)
