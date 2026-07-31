declare module 'speed-tiptap-editor' {
  import { DefineComponent, App } from 'vue'

  export const SpeedTiptapEditor: DefineComponent<any, any, any>

  interface GlobalConfig {
    theme?: 'light' | 'dark'
    [key: string]: any
  }

  const plugin: {
    install: (app: App, config?: GlobalConfig) => void
    setConfig: (config: Partial<GlobalConfig>) => void
    version: string
  }

  export default plugin
}
