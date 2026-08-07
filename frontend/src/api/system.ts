import {http} from './client'

export const ToggleWindow = () => http.post('/window/open')
export const SetWindowHotkey = (keys: string[]) => http.post('/window/hotkey', {keys})
