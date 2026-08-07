<script lang="ts" setup>
import {computed, onMounted, onUnmounted, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {useAppStore} from './stores/app'
import {useSettingsStore} from './stores/settings'
import {themeConfig} from './config/antd-theme'
import {CheckSquareFilled, EditFilled, BookFilled, SettingFilled} from '@ant-design/icons-vue'
import {initShortcutManager, registerAction, unregisterAction, setCurrentModule} from './utils/shortcut-manager'
import * as systemApi from './api/system'
import * as cryptoApi from './api/crypto'
import UnlockScreen from './components/UnlockScreen.vue'

const route = useRoute()
const router = useRouter()
const store = useAppStore()
const settings = useSettingsStore()

const navItems = [
  {key: 'projects', icon: CheckSquareFilled, label: 'TODO'},
  {key: 'notes', icon: EditFilled, label: '日志'},
  {key: 'knowledge', icon: BookFilled, label: '知识'},
  {key: 'settings', icon: SettingFilled, label: '设置'},
]

const currentNav = computed(() => route.name as string)
const locked = ref(false)

function navigateTo(key: string) {
  router.push({name: key})
}

onMounted(async () => {
  // 检查加密状态:password 模式未解锁时先显示解锁界面
  try {
    const s = await cryptoApi.getCryptoStatus()
    locked.value = s.enabled && !s.unlocked
  } catch {
    locked.value = false
  }
  await settings.load()
  initShortcutManager({
    settings,
    getModule: () => route.name as string | null,
    getEngine: () => (document.querySelector('.ne-editor') as any)?.editor ?? null,
  })
  // 模块切换动作
  registerAction('switchTodo', () => navigateTo('projects'))
  registerAction('switchDiary', () => navigateTo('notes'))
  registerAction('switchKnowledge', () => navigateTo('knowledge'))
  registerAction('switchSettings', () => navigateTo('settings'))
  // 显示/隐藏窗口（前端可见时触发；窗口隐藏后由系统热键恢复）
  registerAction('toggleWindow', () => {
    systemApi.ToggleWindow().catch((e) => {
      console.warn('[Window] ToggleWindow 失败:', e)
    })
  })
  setCurrentModule(route.name as string | null)
})

watch(() => route.name, (name) => {
  setCurrentModule(name as string | null)
})

// 窗口热键键位变化 → 通知 Go 重新注册系统热键
watch(
  () => settings.keysFor('toggleWindow').join('+'),
  (sig) => {
    systemApi.SetWindowHotkey(sig ? sig.split('+') : []).catch((e) => {
      console.warn('[Window] SetWindowHotkey 失败:', e)
    })
  }
)

onUnmounted(() => {
  ;['switchTodo', 'switchDiary', 'switchKnowledge', 'switchSettings', 'toggleWindow'].forEach(unregisterAction)
})
</script>

<template>
  <a-config-provider :theme="themeConfig">
  <UnlockScreen v-if="locked" @unlocked="locked = false" />
  <div class="h-screen overflow-hidden">

    <!-- 全局导航栏（PRD HTML 结构）：56px 竖栏 + 图标/标签 + 激活指示条 -->
    <aside class="global-nav" aria-label="主导航">
      <!-- 品牌徽标：知序 竖排双字 -->
      <div class="app-logo" aria-label="知序">知序</div>
      <div class="nav-items nav-items-top">
        <button
          v-for="item in navItems.filter(i => i.key !== 'settings')"
          :key="item.key"
          class="nav-item"
          :class="{active: currentNav === item.key}"
          :aria-label="item.label"
          :aria-current="currentNav === item.key ? 'page' : undefined"
          @click="navigateTo(item.key)"
        >
          <component :is="item.icon" />
          <span class="nav-label">{{ item.label }}</span>
        </button>
      </div>
      <div class="nav-items nav-items-bottom">
        <button
          class="nav-item"
          :class="{active: currentNav === 'settings'}"
          aria-label="设置"
          :aria-current="currentNav === 'settings' ? 'page' : undefined"
          @click="navigateTo('settings')"
        >
          <SettingFilled />
          <span class="nav-label">设置</span>
        </button>
      </div>
    </aside>

    <!-- MAIN CONTENT AREA -->
    <a-flex vertical class="h-screen"
            :style="{marginLeft: '56px', transition: 'all 140ms ease'}">
      <main class="flex-1 overflow-y-auto" style="background: var(--background);">
        <router-view />
      </main>
    </a-flex>

  </div>
  </a-config-provider>
</template>

<style scoped>
/* Ensure the body takes full height */
body, #app {
  margin: 0;
  padding: 0;
  height: 100vh;
  overflow: hidden;
}

/* ======== 全局导航栏（PRD HTML 结构） ======== */
.global-nav {
  position: fixed;
  left: 0;
  top: 0;
  bottom: 0;
  z-index: 20;
  width: 56px;
  flex-shrink: 0;
  height: 100vh;
  background: var(--card);
  border-right: 1px solid var(--border);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 0;
  overflow: hidden;
}

.nav-items {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 100%;
}

.nav-items-top {
  flex: 1;
  justify-content: flex-start;
  padding-top: 12px;
}

.nav-items-bottom {
  flex-shrink: 0;
  justify-content: flex-end;
  padding-bottom: 4px;
}

.nav-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 8px 6px;
  border-radius: var(--radius-sm);
  color: var(--muted-foreground);
  background: transparent;
  border: none;
  cursor: pointer;
  width: 44px;
  position: relative;
  text-decoration: none;
  transition: background 140ms ease, color 140ms ease;
}

.nav-item:hover {
  background: var(--muted);
}

.nav-item .nav-label {
  font-size: 11px;
  line-height: 1;
  text-align: center;
  width: 100%;
}

.nav-item svg {
  width: 24px;
  height: 24px;
  display: block;
  margin: 0 auto;
  flex-shrink: 0;
}
.nav-item .anticon {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.nav-item.active {
  background: var(--muted);
  color: var(--primary);
}

/* ======== 品牌徽标（知序竖排双字） ======== */
.app-logo {
  width: 36px;
  height: 36px;
  margin: 0 auto 16px;
  border-radius: var(--radius-md);
  background: var(--primary);
  color: var(--primary-foreground);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.15;
  letter-spacing: 0.02em;
  user-select: none;
  flex-shrink: 0;
}

</style>
