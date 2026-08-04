<script lang="ts" setup>
import {computed, onMounted} from 'vue'
import {settingSections} from '../config/settings-schema'
import type {SwitchOption} from '../config/settings-schema'
import {useSettingsStore} from '../stores/settings'
import ShortcutSetting from '../components/ShortcutSetting.vue'

const settings = useSettingsStore()

onMounted(() => {
  settings.load()
})

/** 某设置项当前隐藏的名称集合 */
function hiddenSet(module: string, key: string): Set<string> {
  return new Set(settings.listFor(module, key))
}

/** 切换单个选项显隐：visible=true 表示显示（从隐藏列表移除） */
async function toggleHidden(module: string, key: string, name: string, visible: boolean) {
  const current = settings.listFor(module, key)
  const next = visible
    ? current.filter(n => n !== name)
    : [...current, name]
  await settings.setHidden(module, key, next)
}

/** 全部显示 / 全部隐藏 */
async function setAll(module: string, key: string, options: SwitchOption[], showAll: boolean) {
  await settings.setHidden(module, key, showAll ? [] : options.map(o => o.name))
}

/** 提取选项分组（保持出现顺序，去重） */
function groupsOf(options: SwitchOption[]): string[] {
  const seen: string[] = []
  for (const o of options) {
    const g = o.group || ''
    if (!seen.includes(g)) seen.push(g)
  }
  return seen
}

const sections = computed(() => settingSections)
</script>

<template>
  <div class="p-6" style="max-width: 760px;">
    <!-- 按 schema 动态渲染各模块设置 -->
    <div
      v-for="section in sections"
      :key="section.module"
      class="py-5 mb-5"
      style="border-bottom: 1px solid var(--border);"
    >
      <h2 class="text-h2 mb-4">{{ section.title }}</h2>

      <!-- 每模块快捷键设置 -->
      <ShortcutSetting :module="section.module" :title="section.title" />

      <p
        v-if="section.items.length === 0"
        class="text-caption"
        style="color: var(--muted-foreground);"
      >
        该模块暂无设置项
      </p>

      <div v-for="item in section.items" :key="item.key" class="mb-5">
        <p class="text-body font-medium mb-1">{{ item.label }}</p>
        <p
          v-if="item.description"
          class="text-caption mb-2"
          style="color: var(--muted-foreground);"
        >
          {{ item.description }}
        </p>

        <div class="mb-3 flex gap-3">
          <a-button size="small" @click="setAll(section.module, item.key, item.options, true)">
            全部显示
          </a-button>
          <a-button size="small" @click="setAll(section.module, item.key, item.options, false)">
            全部隐藏
          </a-button>
        </div>

        <div v-for="group in groupsOf(item.options)" :key="group" class="mb-3">
          <p class="text-caption mb-1" style="color: var(--muted-foreground);">
            {{ group || '其他' }}
          </p>
          <div class="flex flex-wrap gap-x-6 gap-y-2">
            <div
              v-for="opt in item.options.filter(o => (o.group || '') === group)"
              :key="opt.name"
              class="flex items-center gap-2"
              style="min-width: 150px;"
            >
              <a-switch
                :checked="!hiddenSet(section.module, item.key).has(opt.name)"
                size="small"
                @change="(v: boolean) => toggleHidden(section.module, item.key, opt.name, v)"
              />
              <span class="text-sm">{{ opt.label }}</span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Data Management -->
    <div class="py-5 mb-5" style="border-bottom: 1px solid var(--border);">
      <h2 class="text-h2 mb-4">数据管理</h2>
      <div class="mb-3">
        <p class="text-body font-medium mb-1">数据存储位置</p>
        <a-typography-text code class="text-sm" style="color: var(--muted-foreground);">./data/</a-typography-text>
        <a-typography-text type="secondary" class="block text-caption">exe 文件同级目录下的 data 文件夹</a-typography-text>
      </div>
      <a-button ghost>导出全部数据</a-button>
    </div>

    <!-- About -->
    <div class="py-5">
      <h2 class="text-h2">知序</h2>
      <a-typography-text type="secondary" class="block text-caption">v0.1.0</a-typography-text>
      <a-typography-text type="secondary" class="block text-caption">一款面向个人的资源管理工具</a-typography-text>
    </div>
  </div>
</template>
