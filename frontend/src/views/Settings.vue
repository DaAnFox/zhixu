<script lang="ts" setup>
import {computed, onMounted, onUnmounted, ref} from 'vue'
import {settingSections, settingsTree} from '../config/settings-schema'
import type {SettingsTreeNode, SwitchOption} from '../config/settings-schema'
import {useSettingsStore} from '../stores/settings'
import {setEngineShortcuts} from '../utils/shortcut-manager'
import ShortcutSetting from '../components/ShortcutSetting.vue'
import {message} from 'ant-design-vue'
import * as systemApi from '../api/system'
import * as cryptoApi from '../api/crypto'

const settings = useSettingsStore()
const selected = ref<string>('global.shortcut')

// ── 笔记加密设置 ──
const cryptoStatus = ref<cryptoApi.CryptoStatus | null>(null)
const showCryptoModal = ref(false)
const cryptoPw = ref('')
const cryptoPw2 = ref('')
const cryptoLoading = ref(false)

async function loadCryptoStatus() {
  try {
    cryptoStatus.value = await cryptoApi.getCryptoStatus()
  } catch {
    cryptoStatus.value = null
  }
}

async function onEnableCrypto() {
  if (!cryptoPw.value || cryptoPw.value.length < 6) {
    message.warning('主密码至少 6 位')
    return
  }
  if (cryptoPw.value !== cryptoPw2.value) {
    message.warning('两次输入的密码不一致')
    return
  }
  cryptoLoading.value = true
  try {
    cryptoStatus.value = await cryptoApi.enableEncryption('password', cryptoPw.value)
    showCryptoModal.value = false
    cryptoPw.value = ''
    cryptoPw2.value = ''
    message.success('加密已启用,重启后需输入主密码解锁')
  } catch {
    // 拦截器已提示错误
  } finally {
    cryptoLoading.value = false
  }
}

/** 导出全部数据：调用后端备份接口并提示结果 */
async function onExportAll() {
  try {
    const r = await systemApi.backupData()
    message.success(`备份完成:${r.path}`)
  } catch {
    // 拦截器已提示错误
  }
}

/** 分类折叠状态（默认全部展开） */
const expandedCategories = ref<Set<string>>(new Set(settingsTree.map(n => n.id)))
function toggleCategory(id: string) {
  const s = new Set(expandedCategories.value)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  expandedCategories.value = s
}

const selectedNode = computed<SettingsTreeNode | null>(() => {
  for (const n of settingsTree) {
    if (n.id === selected.value) return {id: n.id, label: n.label} as SettingsTreeNode
    const c = n.children.find(x => x.id === selected.value)
    if (c) return c
  }
  return null
})

/** 面板描述（顶部固定行：标题 + 描述两行） */
const panelDesc = computed(() => {
  const node = selectedNode.value
  if (!node) return ''
  if (node.shortcut) return '自定义各模块切换与窗口显示的快捷键'
  if (node.id === 'data') return '数据备份与存储管理'
  if (node.id === 'about') return '关于知序'
  if (node.id?.includes('.editor')) return '编辑器字号、主题与功能配置'
  return ''
})

/** 当前节点对应的设置项列表 */
const currentItems = computed(() => {
  const node = selectedNode.value
  if (!node?.module) return []
  const section = settingSections.find(s => s.module === node.module)
  if (!section) return []
  if (node.items) return section.items.filter(i => node.items!.includes(i.key))
  if (node.sectionKey) {
    const item = section.items.find(i => i.key === node.sectionKey)
    return item ? [item] : []
  }
  return []
})

/** boolean 设置（读取暂存值） */
function boolValue(module: string, key: string, def: boolean): boolean {
  const v = settings.draftValue(module, key)
  return v === '' ? def : v === 'true'
}

function groupsOf(options: SwitchOption[]): string[] {
  const seen: string[] = []
  for (const o of options) {
    const g = o.group || ''
    if (!seen.includes(g)) seen.push(g)
  }
  return seen
}

function hiddenSet(module: string, key: string): Set<string> {
  return new Set(settings.draftListFor(module, key))
}

function toggleHidden(module: string, key: string, name: string, visible: boolean) {
  const current = settings.draftListFor(module, key)
  const next = visible ? current.filter(n => n !== name) : [...current, name]
  settings.setHidden(module, key, next)
}

function setAll(module: string, key: string, options: SwitchOption[], showAll: boolean) {
  settings.setHidden(module, key, showAll ? [] : options.map(o => o.name))
}

/** 保存全部暂存修改 */
const saving = ref(false)
async function onSave() {
  saving.value = true
  await settings.save()
  saving.value = false
}

/** 丢失焦点自动放弃未保存修改 */
function onWindowBlur() {
  settings.discard()
}

onMounted(() => {
  settings.load()
  loadCryptoStatus()
  // 恢复引擎快捷键清单
  if (settings.engineShortcuts.length) setEngineShortcuts(settings.engineShortcuts)
  window.addEventListener('blur', onWindowBlur)
})

onUnmounted(() => {
  window.removeEventListener('blur', onWindowBlur)
  settings.discard()
})
</script>

<template>
  <div class="settings-layout">
    <!-- 左栏：设置分类树（PRD） -->
    <aside class="settings-sidebar">
      <div class="settings-sidebar-header">
        <span class="settings-sidebar-title">设置</span>
      </div>
      <div class="settings-tree">
        <div v-for="cat in settingsTree" :key="cat.id" class="settings-category"
             :class="{open: expandedCategories.has(cat.id)}">
          <button class="category-toggle" :class="{leaf: cat.children.length === 0}"
                  :aria-expanded="expandedCategories.has(cat.id)"
                  @click="toggleCategory(cat.id)">
            <svg v-if="cat.children.length > 0" class="category-chevron"
                 :class="{open: expandedCategories.has(cat.id)}"
                 viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
            <span class="category-label">{{ cat.label }}</span>
          </button>
          <div v-if="cat.children.length > 0 && expandedCategories.has(cat.id)" class="category-children">
            <button v-for="c in cat.children" :key="c.id" class="tree-item"
                    :class="{active: selected === c.id}"
                    :aria-current="selected === c.id ? 'page' : undefined"
                    @click="selected = c.id">
              <span class="tree-item-label">{{ c.label }}</span>
            </button>
          </div>
        </div>
      </div>
    </aside>

    <!-- 右栏：顶部固定（标题 + 保存按钮） + 面板 -->
    <main class="settings-content">
      <div class="settings-topbar">
        <div class="settings-topbar-left">
          <h2 class="settings-topbar-title">{{ selectedNode?.label }}</h2>
          <p v-if="panelDesc" class="settings-topbar-desc">{{ panelDesc }}</p>
        </div>
        <button class="save-btn" :class="{active: settings.hasDraft}" :disabled="saving" @click="onSave">
          <svg v-if="saving" class="icon-sm animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
          <svg v-else class="icon-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
          {{ saving ? '保存中…' : '保存' }}
        </button>
      </div>

      <div class="settings-panel">
        <!-- 快捷键面板 -->
        <div v-if="selectedNode?.shortcut && selectedNode.module" class="settings-card">
          <ShortcutSetting
            :module="selectedNode.module"
            :title="selectedNode.label"
          />
        </div>

        <!-- 设置项卡片 -->
        <template v-else-if="currentItems.length">
          <div class="settings-card">
            <template v-for="item in currentItems" :key="item.key">
              <!-- 布尔 / 单选：行式 -->
              <div v-if="item.type === 'boolean' || item.type === 'select'" class="setting-row">
                <div class="setting-row-text">
                  <span class="setting-row-label">{{ item.label }}</span>
                  <span v-if="item.description" class="setting-row-desc">{{ item.description }}</span>
                </div>

                <a-switch
                  v-if="item.type === 'boolean'"
                  :checked="boolValue(selectedNode!.module!, item.key, item.booleanDefault ?? false)"
                  @change="(v: boolean) => settings.setValue(selectedNode!.module!, item.key, String(v))"
                />

                <a-select
                  v-else
                  :value="settings.draftValue(selectedNode!.module!, item.key) || item.defaultValue || item.selectOptions?.[0]?.value"
                  style="width: 200px;"
                  @change="(v: string) => settings.setValue(selectedNode!.module!, item.key, v)"
                >
                  <a-select-option v-for="o in item.selectOptions" :key="o.value" :value="o.value">
                    {{ o.label }}
                  </a-select-option>
                </a-select>
              </div>

              <!-- 开关列表（隐藏项） -->
              <div v-else class="setting-block">
                <div class="setting-row-text">
                  <span class="setting-row-label">{{ item.label }}</span>
                  <span v-if="item.description" class="setting-row-desc">{{ item.description }}</span>
                </div>
                <a-flex gap-3 class="mb-3 mt-3">
                  <a-button size="small" @click="setAll(selectedNode!.module!, item.key, item.options!, true)">全部显示</a-button>
                  <a-button size="small" @click="setAll(selectedNode!.module!, item.key, item.options!, false)">全部隐藏</a-button>
                </a-flex>
                <div v-for="group in groupsOf(item.options!)" :key="group" class="mb-3">
                  <p class="text-caption mb-1" style="color: var(--ink-2);">{{ group || '其他' }}</p>
                  <div class="toggle-grid">
                    <label
                      v-for="opt in item.options!.filter(o => (o.group || '') === group)"
                      :key="opt.name"
                      class="toggle-item"
                    >
                      <input
                        type="checkbox"
                        :checked="!hiddenSet(selectedNode!.module!, item.key).has(opt.name)"
                        @change="(e: Event) => toggleHidden(selectedNode!.module!, item.key, opt.name, (e.target as HTMLInputElement).checked)"
                      />
                      <span>{{ opt.label }}</span>
                    </label>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </template>

        <!-- 数据管理 -->
        <template v-else-if="selectedNode?.id === 'data'">
          <div class="settings-card">
            <div class="setting-row">
              <div class="setting-row-text">
                <span class="setting-row-label">数据存储位置</span>
                <span class="setting-row-desc">exe 文件同级目录下的 data 文件夹</span>
              </div>
              <a-typography-text code class="text-body" style="color: var(--muted-foreground);">./data/</a-typography-text>
            </div>
            <div class="setting-row">
              <div class="setting-row-text">
                <span class="setting-row-label">数据导出</span>
                <span class="setting-row-desc">将全部数据导出为备份文件</span>
              </div>
              <a-button ghost @click="onExportAll">导出全部数据</a-button>
            </div>
            <div class="setting-row">
              <div class="setting-row-text">
                <span class="setting-row-label">笔记加密</span>
                <span class="setting-row-desc">
                  {{ cryptoStatus?.enabled ? `已启用（${cryptoStatus.mode === 'password' ? '主密码' : '自动密钥'}）` : '未启用' }}
                </span>
              </div>
              <a-button ghost @click="showCryptoModal = true">
                {{ cryptoStatus?.enabled ? '管理' : '启用加密' }}
              </a-button>
            </div>
          </div>
        </template>

        <!-- 关于 -->
        <template v-else-if="selectedNode?.id === 'about'">
          <div class="settings-card">
            <h3 class="text-h3 mb-1">知序</h3>
            <a-typography-text type="secondary" class="block text-caption">v0.1.0</a-typography-text>
            <a-typography-text type="secondary" class="block text-caption mt-1">一款面向个人的资源管理工具</a-typography-text>
          </div>
        </template>
      </div>
    </main>

    <a-modal
      v-model:open="showCryptoModal"
      title="启用笔记加密"
      width="400px"
      wrapClassName="zhixu-modal"
      :footer="null"
      :maskClosable="true"
    >
      <div class="crypto-modal-body">
        <p class="text-caption" style="margin: 0 0 12px; color: var(--ink-2);">
          设置主密码后,正文将以 AES-GCM 加密存储,每次启动需输入主密码解锁。
        </p>
        <a-input-password v-model:value="cryptoPw" placeholder="主密码（至少 6 位）" style="margin-bottom: 10px;" />
        <a-input-password v-model:value="cryptoPw2" placeholder="再次输入主密码" style="margin-bottom: 12px;" @pressEnter="onEnableCrypto" />
        <div class="modal-actions">
          <a-button @click="showCryptoModal = false">取消</a-button>
          <a-button type="primary" :loading="cryptoLoading" @click="onEnableCrypto">启用加密</a-button>
        </div>
      </div>
    </a-modal>
  </div>
</template>

<style scoped>
.settings-layout {
  display: flex;
  width: 100%;
  min-width: 0;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

/* ═══ 左栏：设置分类树（PRD） ═══ */
.settings-sidebar {
  width: 260px;
  flex-shrink: 0;
  min-width: 0;
  height: 100%;
  background: var(--card);
  border-right: 1px solid var(--border);
  box-shadow: 1px 0 4px rgba(15, 23, 42, 0.03);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.settings-sidebar-header {
  height: 52px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  display: flex;
  align-items: center;
  padding: 0 16px;
}
.settings-sidebar-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--ink);
}
.settings-tree {
  flex: 1;
  overflow-y: auto;
  padding: 8px 10px 12px;
}
.settings-category { margin-bottom: 2px; }
.category-toggle {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 7px 8px;
  border-radius: var(--radius-md);
  background: transparent;
  border: none;
  color: var(--ink);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  text-align: left;
  transition: background 140ms ease;
}
.category-toggle:hover { background: var(--muted); }
.category-chevron {
  width: 14px;
  height: 14px;
  color: var(--ink-3);
  flex-shrink: 0;
  transition: transform 140ms ease;
}
.category-chevron.open { transform: rotate(180deg); }
.category-children { padding-left: 18px; padding-top: 2px; }
.tree-item {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 6px 10px;
  border-radius: var(--radius-md);
  background: transparent;
  border: none;
  color: var(--ink-2);
  font-size: 13px;
  cursor: pointer;
  text-align: left;
  margin-bottom: 2px;
  transition: background 140ms ease, color 140ms ease;
}
.tree-item:hover { background: var(--muted); color: var(--ink); }
.tree-item.active { background: rgba(79, 109, 247, 0.10); color: var(--primary); font-weight: 500; }
.tree-item-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

/* ═══ 右栏 ═══ */
.settings-content {
  flex: 1;
  min-width: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--card);
}
.settings-topbar {
  height: 52px;
  flex-shrink: 0;
  border-bottom: 1px solid var(--border);
  background: var(--card);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
}
.settings-topbar-title {
  font-size: 20px;
  font-weight: 600;
  color: var(--ink);
  margin: 0;
}
.settings-topbar-left {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}
.settings-topbar-desc {
  font-size: 13px;
  color: var(--ink-2);
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.save-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  color: var(--ink-2);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 140ms ease;
}
.save-btn:hover { border-color: var(--primary); color: var(--primary); }
.save-btn.active {
  background: var(--primary);
  border-color: var(--primary);
  color: var(--primary-foreground);
}
.save-btn.active:hover { filter: brightness(0.92); }
.save-btn:disabled { opacity: 0.6; cursor: not-allowed; }
.settings-panel {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 32px 40px;
}
.settings-card {
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  padding: 20px 24px;
  box-shadow: var(--shadow-1);
}
.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 14px 0;
  border-bottom: 1px solid var(--border);
}
.setting-row:last-child { border-bottom: none; }
.setting-block { padding: 14px 0 4px; border-bottom: 1px solid var(--border); }
.setting-block:last-child { border-bottom: none; }
.setting-row-text { flex: 1; min-width: 0; }
.setting-row-label { display: block; font-size: 14px; font-weight: 500; color: var(--ink); margin-bottom: 3px; }
.setting-row-desc { display: block; font-size: 12px; color: var(--ink-2); line-height: 1.45; }

/* PRD toggle-grid：隐藏项网格复选 */
.toggle-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 10px 12px;
}
.toggle-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--border);
  background: var(--card);
  color: var(--ink);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease;
}
.toggle-item:hover {
  border-color: var(--primary);
  background: rgba(79, 109, 247, 0.04);
}
.toggle-item input[type="checkbox"] {
  width: 16px;
  height: 16px;
  accent-color: var(--primary);
  flex-shrink: 0;
  cursor: pointer;
}
.toggle-item span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
