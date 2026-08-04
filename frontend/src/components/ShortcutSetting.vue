<script lang="ts" setup>
import {computed, onBeforeUnmount, ref} from 'vue'
import {Modal} from 'ant-design-vue'
import {shortcutSections} from '../config/settings-schema'
import type {ShortcutFunction} from '../config/settings-schema'
import {useSettingsStore} from '../stores/settings'
import {engineShortcutLabels, findConflicts, getEngineShortcuts, isReserved} from '../utils/shortcut-manager'

const props = defineProps<{
  module: string
  title: string
}>()

const settings = useSettingsStore()

/** 应用层功能（含预留位） */
const funcs = computed<ShortcutFunction[]>(() =>
  shortcutSections.find(s => s.module === props.module)?.shortcuts ?? []
)

/** 引擎内置快捷键：优先运行时枚举（store），否则用静态清单兜底 */
const engineShortcuts = computed(() => {
  if (props.module !== 'knowledge') return []
  return settings.engineShortcuts.length ? settings.engineShortcuts : getEngineShortcuts()
})

/** 应用层功能按组分 */
const groupedFuncs = computed(() => {
  const map = new Map<string, typeof funcs.value>()
  for (const f of funcs.value) {
    const g = f.group || '其他'
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push(f)
  }
  return Array.from(map.entries())
})

/** 引擎快捷键按组分 */
const groupedEngine = computed(() => {
  const map = new Map<string, typeof engineShortcuts.value>()
  for (const s of engineShortcuts.value) {
    const g = s.group || '其他'
    if (!map.has(g)) map.set(g, [])
    map.get(g)!.push(s)
  }
  return Array.from(map.entries())
})

/** 键位显示格式化：['ctrl','shift','x'] → Ctrl+Shift+X */
const keyCodeMap: Record<number, string> = {
  187: '=', 188: ',', 189: '-', 190: '.', 219: '[', 220: '\\', 221: ']',
}
const namedKeys: Record<string, string> = {
  end: 'End', enter: 'Enter', tab: 'Tab', escape: 'Esc', home: 'Home',
  pageup: 'PageUp', pagedown: 'PageDown', delete: 'Delete', backspace: 'Backspace',
}
function displayKeys(keys: string[]): string {
  if (!keys.length) return ''
  return keys.map(k => {
    const lower = k.toLowerCase()
    if (lower === 'ctrl') return 'Ctrl'
    if (lower === 'alt') return 'Alt'
    if (lower === 'shift') return 'Shift'
    // 数字键直接显示；三位键码映射为符号
    if (/^\d+$/.test(lower)) {
      const code = Number(lower)
      return code <= 9 ? lower : (keyCodeMap[code] || String.fromCharCode(code))
    }
    if (namedKeys[lower]) return namedKeys[lower]
    return lower.length === 1 ? lower.toUpperCase() : lower
  }).join('+')
}

const recordingId = ref<string | null>(null)
const recordLabel = ref('')
const recordFromEngine = ref(false)

function startRecord(id: string, label: string, fromEngine = false) {
  recordingId.value = id
  recordLabel.value = label
  recordFromEngine.value = fromEngine
}

function onRecordKeydown(e: KeyboardEvent) {
  if (recordingId.value === null) return
  e.preventDefault()
  e.stopPropagation()
  const key = e.key.toLowerCase()
  if (key === 'escape') {
    stopRecord()
    return
  }
  if (key === 'backspace' || key === 'delete') {
    // 清除自定义键位（恢复默认）
    settings.setShortcut(recordingId.value, [])
    stopRecord()
    return
  }
  if (['ctrl', 'alt', 'shift', 'meta'].includes(key)) return
  const mods: string[] = []
  if (e.ctrlKey) mods.push('ctrl')
  if (e.altKey) mods.push('alt')
  if (e.shiftKey) mods.push('shift')
  if (mods.length === 0) return
  commit([...mods, key])
}

function commit(keys: string[]) {
  const id = recordingId.value
  if (!id) return
  const fromEngine = recordFromEngine.value
  stopRecord()
  if (isReserved(keys)) {
    Modal.warning({ title: '无法绑定', content: '该组合为系统保留快捷键，请换一个。' })
    return
  }
  const conflicts = findConflicts(id, keys, props.module)
  if (conflicts.length > 0) {
    Modal.confirm({
      title: '快捷键冲突',
      content: `该快捷键已被「${conflicts.join('、')}」使用。继续将强制覆盖（原功能恢复默认键位）。`,
      okText: '强制覆盖',
      cancelText: '取消',
      onOk: () => save(id, keys, fromEngine),
    })
    return
  }
  save(id, keys, fromEngine)
}

function save(id: string, keys: string[], fromEngine: boolean) {
  if (fromEngine) {
    Modal.confirm({
      title: '修改编辑器内置快捷键',
      content: '该快捷键为编辑器内置功能，修改后原键位将失效。是否继续？',
      okText: '继续',
      cancelText: '取消',
      onOk: () => settings.setShortcut(id, keys),
    })
  } else {
    settings.setShortcut(id, keys)
  }
}

function stopRecord() {
  recordingId.value = null
  recordLabel.value = ''
}

window.addEventListener('keydown', onRecordKeydown, true)
onBeforeUnmount(() => window.removeEventListener('keydown', onRecordKeydown, true))

/** 恢复默认：清除该模块全部自定义键位 */
async function resetModule() {
  const ids = [
    ...funcs.value.map(f => f.id),
    ...engineShortcuts.value.map(s => 'engine.' + s.name),
  ]
  for (const id of ids) {
    await settings.setShortcut(id, [])
  }
}

/** 某功能的默认键位（引擎为枚举值，应用层为 schema 默认） */
function defaultKeysOf(id: string): string[] {
  const f = funcs.value.find(x => x.id === id)
  if (f) return f.defaultKeys
  const es = engineShortcuts.value.find(s => 'engine.' + s.name === id)
  return es ? es.keys : []
}
</script>

<template>
  <div class="shortcut-section">
    <div class="flex items-center gap-3 mb-3">
      <p class="text-body font-medium mb-0">快捷键</p>
      <a-button size="small" @click="resetModule">恢复默认</a-button>
    </div>

    <div class="shortcut-table">
      <div class="shortcut-row shortcut-head">
        <span class="col-func">功能</span>
        <span class="col-default">默认快捷键</span>
        <span class="col-custom">自定义快捷键</span>
      </div>

      <!-- 应用层功能（分组） -->
      <template v-for="[group, items] in groupedFuncs" :key="group">
        <div class="shortcut-group-title">{{ group }}</div>
        <div v-for="f in items" :key="f.id" class="shortcut-row">
          <span class="col-func">{{ f.label }}</span>
          <span class="col-default shortcut-readonly">{{ displayKeys(f.defaultKeys) || '—' }}</span>
          <span class="col-custom">
            <button
              class="shortcut-key"
              :class="{ recording: recordingId === f.id }"
              @click="startRecord(f.id, f.label)"
            >
              {{ recordingId === f.id ? '按下组合键…(Esc 取消, Backspace 清除)' : (settings.shortcuts[f.id]?.length ? displayKeys(settings.shortcuts[f.id]) : '未设置') }}
            </button>
          </span>
        </div>
      </template>

      <!-- 引擎内置快捷键（知识模块，分组） -->
      <template v-if="props.module === 'knowledge'">
        <div v-if="engineShortcuts.length === 0" class="shortcut-group-title">编辑器内置</div>
        <template v-for="[group, items] in groupedEngine" :key="'e' + group">
          <div class="shortcut-group-title">{{ group }}</div>
          <div v-for="s in items" :key="s.name" class="shortcut-row">
            <span class="col-func">{{ engineShortcutLabels[s.name] || s.text || s.name }}</span>
            <span class="col-default shortcut-readonly">{{ displayKeys(s.keys) }}</span>
            <span class="col-custom">
              <button
                class="shortcut-key"
                :class="{ recording: recordingId === 'engine.' + s.name }"
                @click="startRecord('engine.' + s.name, s.text || s.name, true)"
              >
                {{ recordingId === 'engine.' + s.name ? '按下组合键…' : (settings.shortcuts['engine.' + s.name]?.length ? displayKeys(settings.shortcuts['engine.' + s.name]) : '未设置') }}
              </button>
            </span>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.shortcut-table {
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
}
.shortcut-row {
  display: flex;
  align-items: center;
  padding: 7px 12px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}
.shortcut-row:last-child {
  border-bottom: none;
}
.shortcut-head {
  background: #faf9f7;
  font-weight: 600;
  color: var(--text-secondary);
}
.shortcut-group-title {
  padding: 8px 12px 4px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-tertiary);
  background: #faf9f7;
  border-bottom: 1px solid var(--border);
}
.col-func {
  flex: 1;
  min-width: 0;
}
.col-default {
  width: 160px;
  flex-shrink: 0;
}
.col-custom {
  width: 200px;
  flex-shrink: 0;
  text-align: right;
}
.shortcut-readonly {
  color: var(--text-tertiary);
}
.shortcut-key {
  min-width: 110px;
  padding: 3px 10px;
  border: 1px solid #d0d5da;
  border-radius: 4px;
  background: #f7f8fa;
  color: #57606a;
  font-size: 12px;
  cursor: pointer;
  text-align: center;
  font-family: inherit;
}
.shortcut-key:hover {
  border-color: #E8832A;
  color: #E8832A;
}
.shortcut-key.recording {
  outline: 2px solid #E8832A;
  color: #E8832A;
}
</style>
