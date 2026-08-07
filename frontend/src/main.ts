import {createApp} from 'vue'
import {createPinia} from 'pinia'
import Antd from 'ant-design-vue'
import App from './App.vue'
import router from './router'
import './style.css'
import 'ant-design-vue/dist/reset.css'
import {themeConfig} from './config/antd-theme'

// 将 antd token 注入为全局 CSS 变量,自定义样式通过 var(--ant-*) 联动主题
const token = themeConfig.token
const cssVarMap: Record<string, string | undefined> = {
  '--ant-color-primary': token.colorPrimary,
  '--ant-color-bg-layout': token.colorBgLayout,
  '--ant-color-bg-container': token.colorBgContainer,
  '--ant-color-bg-elevated': token.colorBgElevated,
  '--ant-color-bg-spotlight': token.colorBgSpotlight,
  '--ant-color-text': token.colorText,
  '--ant-color-text-secondary': token.colorTextSecondary,
  '--ant-color-text-tertiary': token.colorTextTertiary,
  '--ant-color-border': token.colorBorder,
  '--ant-color-success': token.colorSuccess,
  '--ant-color-warning': token.colorWarning,
  '--ant-color-error': token.colorError,
  '--ant-color-info': token.colorInfo,
  '--ant-color-white': '#FFFFFF',
}
for (const [k, v] of Object.entries(cssVarMap)) {
  if (v) document.documentElement.style.setProperty(k, v)
}

// 滚动时临时显示滚动条(hover 时由 CSS 控制),停止滚动后自动隐藏
let scrollbarTimer: number | undefined
document.addEventListener('scroll', (e) => {
  const el = e.target
  if (!(el instanceof HTMLElement)) return
  el.classList.add('scrolling')
  if (scrollbarTimer) window.clearTimeout(scrollbarTimer)
  scrollbarTimer = window.setTimeout(() => {
    document.querySelectorAll('.scrolling').forEach(n => n.classList.remove('scrolling'))
  }, 400)
}, true)

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(Antd)
app.mount('#app')
