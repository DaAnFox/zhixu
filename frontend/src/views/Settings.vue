<script lang="ts" setup>
import {computed, onMounted, ref} from 'vue'
import {settingSections, settingsTree} from '../config/settings-schema'
import type {SettingsTreeNode, SwitchOption} from '../config/settings-schema'
import {useSettingsStore} from '../stores/settings'
import {setEngineShortcuts} from '../utils/shortcut-manager'
import ShortcutSetting from '../components/ShortcutSetting.vue'

const settings = useSettingsStore()
const selected = ref<string>('global.shortcut')

onMounted(() => {
  settings.load()
  // 恢复引擎快捷键清单（若知识模块加载过则保留）
  if (settings.engineShortcuts.length) setEngineShortcuts(settings.engineShortcuts)
})

/** 左栏树数据（a-tree 格式） */
const treeData = computed(() =>
  settingsTree.map(n => ({
    title: n.label,
    key: n.id,
    children: n.children.length
      ? n.children.map(c => ({ title: c.label, key: c.id }))
      : undefined,
  }))
)

/** 当前选中节点 */
const selectedNode = computed<SettingsTreeNode | null>(() => {
  for (const n of settingsTree) {
    if (n.id === selected.value) return { id: n.id, label: n.label } as SettingsTreeNode
    const c = n.children.find(x => x.id === selected.value)
    if (c) return c
  }
  return null
})

function onSelect(keys: any[]) {
  if (keys.length) selected.value = String(keys[0])
}

/** 当前节点对应的设置项列表（支持 items 多设置项与 sectionKey 单项） */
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

/** boolean 设置的当前值 */
function boolValue(module: string, key: string, def: boolean): boolean {
  const v = settings.getValue(module, key)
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
  return new Set(settings.listFor(module, key))
}

async function toggleHidden(module: string, key: string, name: string, visible: boolean) {
  const current = settings.listFor(module, key)
  const next = visible ? current.filter(n => n !== name) : [...current, name]
  await settings.setHidden(module, key, next)
}

async function setAll(module: string, key: string, options: SwitchOption[], showAll: boolean) {
  await settings.setHidden(module, key, showAll ? [] : options.map(o => o.name))
}
</script>

<template>
  <div class="settings-layout">
    <!-- 左栏：设置树 -->
    <aside class="settings-sidebar">
      <div class="settings-sidebar-title">设置</div>
      <a-tree
        :tree-data="treeData"
        :default-expand-all="true"
        :selected-keys="[selected]"
        @select="onSelect"
      />
    </aside>

    <!-- 右栏：具体设置 -->
    <main class="settings-content">
      <h2 class="text-h2 mb-4">{{ selectedNode?.label }}</h2>

      <!-- 快捷键分组 -->
      <ShortcutSetting
        v-if="selectedNode?.shortcut && selectedNode.module"
        :module="selectedNode.module"
        :title="selectedNode.label"
      />

      <!-- 开关列表/单选/布尔设置项 -->
      <template v-else-if="currentItems.length">
        <div v-for="item in currentItems" :key="item.key" class="mb-6">
          <div class="flex items-center justify-between">
            <div>
              <p class="text-body font-medium mb-1">{{ item.label }}</p>
              <p v-if="item.description" class="text-caption" style="color: var(--muted-foreground);">
                {{ item.description }}
              </p>
            </div>

            <!-- 布尔开关 -->
            <a-switch
              v-if="item.type === 'boolean'"
              :checked="boolValue(selectedNode!.module!, item.key, item.booleanDefault ?? false)"
              @change="(v: boolean) => settings.setValue(selectedNode!.module!, item.key, String(v))"
            />

            <!-- 单选 -->
            <a-select
              v-else-if="item.type === 'select'"
              :value="settings.getValue(selectedNode!.module!, item.key) || item.selectOptions?.[0]?.value"
              style="width: 200px;"
              @change="(v: string) => settings.setValue(selectedNode!.module!, item.key, v)"
            >
              <a-select-option v-for="o in item.selectOptions" :key="o.value" :value="o.value">
                {{ o.label }}
              </a-select-option>
            </a-select>
          </div>

          <!-- 开关列表 -->
          <template v-if="item.type !== 'select' && item.type !== 'boolean'">
            <div class="mb-3 flex gap-3">
              <a-button size="small" @click="setAll(selectedNode!.module!, item.key, item.options!, true)">全部显示</a-button>
              <a-button size="small" @click="setAll(selectedNode!.module!, item.key, item.options!, false)">全部隐藏</a-button>
            </div>
            <div v-for="group in groupsOf(item.options!)" :key="group" class="mb-3">
              <p class="text-caption mb-1" style="color: var(--muted-foreground);">{{ group || '其他' }}</p>
              <div class="flex flex-wrap gap-x-6 gap-y-2">
                <div
                  v-for="opt in item.options!.filter(o => (o.group || '') === group)"
                  :key="opt.name"
                  class="flex items-center gap-2"
                  style="min-width: 150px;"
                >
                  <a-switch
                    :checked="!hiddenSet(selectedNode!.module!, item.key).has(opt.name)"
                    size="small"
                    @change="(v: boolean) => toggleHidden(selectedNode!.module!, item.key, opt.name, v)"
                  />
                  <span class="text-sm">{{ opt.label }}</span>
                </div>
              </div>
            </div>
          </template>
        </div>
      </template>

      <!-- 数据管理 -->
      <template v-else-if="selectedNode?.id === 'data'">
        <div class="mb-3">
          <p class="text-body font-medium mb-1">数据存储位置</p>
          <a-typography-text code class="text-sm" style="color: var(--muted-foreground);">./data/</a-typography-text>
          <a-typography-text type="secondary" class="block text-caption">exe 文件同级目录下的 data 文件夹</a-typography-text>
        </div>
        <a-button ghost>导出全部数据</a-button>
      </template>

      <!-- 关于 -->
      <template v-else-if="selectedNode?.id === 'about'">
        <h3 class="text-h3">知序</h3>
        <a-typography-text type="secondary" class="block text-caption">v0.1.0</a-typography-text>
        <a-typography-text type="secondary" class="block text-caption">一款面向个人的资源管理工具</a-typography-text>
      </template>
    </main>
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
.settings-sidebar {
  width: 260px;
  flex-shrink: 0;
  border-right: 1px solid var(--border);
  overflow-y: auto;
  padding: 12px 8px;
}
.settings-sidebar-title {
  font-weight: 600;
  font-size: 13px;
  color: var(--text);
  padding: 4px 8px 10px;
}
.settings-content {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 20px 28px;
}
</style>
