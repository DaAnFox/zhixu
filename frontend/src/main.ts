import {createApp} from 'vue'
import {createPinia} from 'pinia'
import Antd from 'ant-design-vue'
import App from './App.vue'
import router from './router'
import './style.css'
import 'ant-design-vue/dist/reset.css'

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
