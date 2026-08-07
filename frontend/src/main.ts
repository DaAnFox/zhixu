import {createApp} from 'vue'
import {createPinia} from 'pinia'
import Antd from 'ant-design-vue'
import App from './App.vue'
import router from './router'
import './style.css'
import 'ant-design-vue/dist/reset.css'
import {WindowShow} from '../wailsjs/runtime/runtime'

// 开发模式下注入浏览器 mock，用于沙箱 UI 验证（验证完成后删除）
if (import.meta.env.DEV) {
  const {setupBrowserMock} = await import('./mock/browser-mock')
  setupBrowserMock()
}

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(Antd)
app.mount('#app')

// ── 启动窗口显示（配合 main.go StartHidden: true）──
// 窗口创建时隐藏 → 前端渲染就绪后以最大化状态显示，消除启动"黑框一闪"
// 兜底：3 秒后强制显示，防止异常导致窗口永不出现
function showMainWindow() {
  try {
    WindowShow()
  } catch (e) {
    console.warn('[Window] WindowShow 失败:', e)
  }
}
showMainWindow()
setTimeout(showMainWindow, 3000)
