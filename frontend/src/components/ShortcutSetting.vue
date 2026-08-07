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
    <a-flex justify="space-between" align="center" class="mb-4">
      <p class="text-caption mb-0" style="color: var(--ink-2);">自定义快捷键配置</p>
      <a-button size="small" @click="resetModule">恢复默认</a-button>
    </a-flex>

    <!-- 单表格：分组用 colspan 行，列宽全局对齐 -->
    <table class="settings-table">
      <thead>
        <tr>
          <th>功能</th>
          <th>默认快捷键</th>
          <th>自定义快捷键</th>
        </tr>
      </thead>
      <tbody>
        <!-- 应用层功能（分组） -->
        <template v-for="[group, items] in groupedFuncs" :key="group">
          <tr class="group-row">
            <td colspan="3">{{ group }}</td>
          </tr>
          <tr v-for="f in items" :key="f.id">
            <td class="cell-feature">{{ f.label }}</td>
            <td class="cell-default"><kbd>{{ displayKeys(f.defaultKeys) || '—' }}</kbd></td>
            <td class="cell-custom">
              <button
                class="shortcut-key"
                :class="{ recording: recordingId === f.id, 'is-empty': !settings.draftKeysFor(f.id).length }"
                @click="startRecord(f.id, f.label)"
              >
                {{ recordingId === f.id ? '按下组合键…(Esc 取消, Backspace 清除)' : (settings.draftKeysFor(f.id).length ? displayKeys(settings.draftKeysFor(f.id)) : '未设置') }}
              </button>
            </td>
          </tr>
        </template>

        <!-- 引擎内置快捷键（知识模块，分组） -->
        <template v-if="props.module === 'knowledge'">
          <tr v-if="engineShortcuts.length === 0" class="group-row">
            <td colspan="3">编辑器内置</td>
          </tr>
          <template v-for="[group, items] in groupedEngine" :key="'e' + group">
            <tr class="group-row">
              <td colspan="3">{{ group }}</td>
            </tr>
            <tr v-for="s in items" :key="s.name">
              <td class="cell-feature">{{ engineShortcutLabels[s.name] || s.text || s.name }}</td>
              <td class="cell-default"><kbd>{{ displayKeys(s.keys) }}</kbd></td>
              <td class="cell-custom">
                <button
                  class="shortcut-key"
                  :class="{ recording: recordingId === 'engine.' + s.name, 'is-empty': !settings.draftKeysFor('engine.' + s.name).length }"
                  @click="startRecord('engine.' + s.name, s.text || s.name, true)"
                >
                  {{ recordingId === 'engine.' + s.name ? '按下组合键…' : (settings.draftKeysFor('engine.' + s.name).length ? displayKeys(settings.draftKeysFor('engine.' + s.name)) : '未设置') }}
              </button>
            </td>
          </tr>
          </template>
        </template>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
/* 分组行（colspan）：13px/600 + 下边框 */
.group-row td {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink);
  padding: 10px 12px;
  background: var(--muted);
}

/* PRD settings-table */
.settings-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 13px;
}
.settings-table th {
  text-align: left;
  padding: 8px 12px;
  color: var(--ink-2);
  font-weight: 500;
  border-bottom: 1px solid var(--border);
}
.settings-table td {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border);
  color: var(--ink);
}
.settings-table tr:last-child td {
  border-bottom: none;
}

/* PRD cell-default kbd 键帽 */
.cell-default kbd {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-2);
  background: var(--muted);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  padding: 2px 6px;
}
.cell-feature { white-space: nowrap; }
.cell-custom { text-align: left; }

/* PRD cell-custom 输入框样式（录制按钮复用） */
.shortcut-key {
  width: 160px;
  max-width: 160px;
  padding: 5px 10px;
  font-size: 13px;
  color: var(--ink);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  background: var(--card);
  text-align: center;
  cursor: pointer;
  font-family: inherit;
  transition: border-color 140ms ease, box-shadow 140ms ease;
}
.shortcut-key:hover { border-color: var(--primary); }
.shortcut-key:focus,
.shortcut-key.recording {
  border-color: var(--primary);
  box-shadow: 0 0 0 3px rgba(79, 109, 247, 0.12);
}
.shortcut-key.is-empty {
  border-color: var(--primary);
  color: var(--primary);
  background: rgba(79, 109, 247, 0.04);
}
.shortcut-key.is-empty:hover {
  border-color: var(--primary);
  color: var(--primary);
  background: rgba(79, 109, 247, 0.08);
}
</style>
