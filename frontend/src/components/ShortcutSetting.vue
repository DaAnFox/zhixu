<script lang="ts" setup>
import {computed, onBeforeUnmount, ref} from 'vue'
import {Modal} from 'ant-design-vue'
import {shortcutSections} from '../config/settings-schema'
import type {ShortcutFunction} from '../config/settings-schema'
import {useSettingsStore} from '../stores/settings'
import {findConflicts, getEngineShortcuts, isReserved} from '../utils/shortcut-manager'

const props = defineProps<{
  module: string
  title: string
}>()

const settings = useSettingsStore()
const funcs = computed<ShortcutFunction[]>(() =>
  shortcutSections.find(s => s.module === props.module)?.shortcuts ?? []
)

/** 预留功能位（无默认键，供"新增快捷键"绑定） */
const reservedFuncs: ShortcutFunction[] = [
  { id: 'knowledgeNewDoc', label: '知识：新建文档', defaultKeys: [], scope: 'module', module: 'knowledge' },
  { id: 'knowledgeSaveDoc', label: '知识：保存文档', defaultKeys: [], scope: 'module', module: 'knowledge' },
  { id: 'todoNew', label: 'TODO：新建（预留）', defaultKeys: [], scope: 'module', module: 'todo' },
  { id: 'todoSave', label: 'TODO：保存（预留）', defaultKeys: [], scope: 'module', module: 'todo' },
  { id: 'diaryNew', label: '日志：新建（预留）', defaultKeys: [], scope: 'module', module: 'diary' },
  { id: 'diarySave', label: '日志：保存（预留）', defaultKeys: [], scope: 'module', module: 'diary' },
]

const moduleReserved = computed(() => reservedFuncs.filter(f => f.module === props.module))

/** 键位显示格式化：['ctrl','shift','x'] → Ctrl+Shift+X */
function displayKeys(keys: string[]): string {
  if (!keys.length) return '未设置'
  return keys.map(k => {
    const lower = k.toLowerCase()
    if (lower === 'ctrl') return 'Ctrl'
    if (lower === 'alt') return 'Alt'
    if (lower === 'shift') return 'Shift'
    if (/^\d+$/.test(lower)) return String.fromCharCode(Number(lower))
    return lower.length === 1 ? lower.toUpperCase() : lower
  }).join('+')
}

/** 录制状态 */
const recordingId = ref<string | null>(null)
const recordingKeys = ref<string[]>([])
const recordLabel = ref('')
const recordFromEngine = ref(false)

function startRecord(f: ShortcutFunction, fromEngine = false) {
  recordingId.value = f.id
  recordingKeys.value = [...(settings.keysFor(f.id))]
  recordLabel.value = f.label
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
    recordingKeys.value = []
    return
  }
  // 忽略纯修饰键
  if (['ctrl', 'alt', 'shift', 'meta'].includes(key)) return
  const mods: string[] = []
  if (e.ctrlKey) mods.push('ctrl')
  if (e.altKey) mods.push('alt')
  if (e.shiftKey) mods.push('shift')
  const next = [...mods, key]
  // 必须至少一个修饰键（避免误触发）
  if (mods.length === 0) return
  recordingKeys.value = next
  commitRecord(next)
}

function commitRecord(keys: string[]) {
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

async function save(id: string, keys: string[], fromEngine: boolean) {
  if (fromEngine) {
    // 引擎快捷键：二次确认
    Modal.confirm({
      title: '修改编辑器内置快捷键',
      content: '该快捷键为编辑器内置功能，修改后原键位将失效。是否继续？',
      okText: '继续',
      cancelText: '取消',
      onOk: () => settings.setShortcut(id, keys),
    })
  } else {
    await settings.setShortcut(id, keys)
  }
}

function stopRecord() {
  recordingId.value = null
  recordingKeys.value = []
}

window.addEventListener('keydown', onRecordKeydown, true)
onBeforeUnmount(() => window.removeEventListener('keydown', onRecordKeydown, true))

/** 恢复默认 */
async function resetModule() {
  await settings.resetModuleShortcuts(props.module)
  for (const r of moduleReserved.value) {
    await settings.setShortcut(r.id, [])
  }
}

/** 引擎快捷键（知识模块） */
const engineShortcuts = computed(() => (props.module === 'knowledge' ? getEngineShortcuts() : []))
const showEngine = computed(() => props.module === 'knowledge' && engineShortcuts.value.length > 0)
</script>

<template>
  <div class="shortcut-section">
    <div class="flex items-center gap-3 mb-3">
      <p class="text-body font-medium mb-0">{{ title }}快捷键</p>
      <a-button size="small" @click="resetModule">恢复默认</a-button>
    </div>

    <!-- 应用层快捷键列表 -->
    <div
      v-for="f in funcs"
      :key="f.id"
      class="flex items-center justify-between py-1.5 px-2 rounded"
      style="border: 1px solid var(--border); margin-bottom: 6px;"
    >
      <span class="text-sm">{{ f.label }}</span>
      <button
        class="shortcut-key"
        @click="startRecord(f)"
        :style="recordingId === f.id ? { outline: '2px solid #E8832A' } : {}"
      >
        {{ recordingId === f.id ? '按下组合键…(Esc 取消, Backspace 清除)' : displayKeys(settings.keysFor(f.id)) }}
      </button>
    </div>

    <!-- 预留功能位（新增快捷键） -->
    <div
      v-for="r in moduleReserved"
      :key="r.id"
      class="flex items-center justify-between py-1.5 px-2 rounded"
      style="border: 1px dashed var(--border); margin-bottom: 6px; opacity: 0.85;"
    >
      <span class="text-sm">{{ r.label }}</span>
      <button
        class="shortcut-key"
        @click="startRecord(r)"
        :style="recordingId === r.id ? { outline: '2px solid #E8832A' } : {}"
      >
        {{ recordingId === r.id ? '按下组合键…' : displayKeys(settings.keysFor(r.id)) }}
      </button>
    </div>

    <!-- 引擎内置快捷键（知识模块，可修改，二次确认） -->
    <template v-if="showEngine">
      <p class="text-caption mt-3 mb-1" style="color: var(--muted-foreground);">
        编辑器内置快捷键（修改需二次确认）
      </p>
      <div
        v-for="s in engineShortcuts"
        :key="s.name"
        class="flex items-center justify-between py-1.5 px-2 rounded"
        style="border: 1px solid var(--border); margin-bottom: 4px;"
      >
        <span class="text-sm">{{ s.text || s.name }}</span>
        <button
          class="shortcut-key"
          @click="startRecord({ id: 'engine.' + s.name, label: s.text || s.name, defaultKeys: s.keys, scope: 'module', module: 'knowledge' }, true)"
          :style="recordingId === 'engine.' + s.name ? { outline: '2px solid #E8832A' } : {}"
        >
          {{ recordingId === 'engine.' + s.name ? '按下组合键…' : displayKeys(settings.keysFor('engine.' + s.name)) }}
        </button>
      </div>
    </template>
    <p
      v-else-if="props.module === 'knowledge'"
      class="text-caption mt-3"
      style="color: var(--muted-foreground);"
    >
      编辑器内置快捷键将在打开知识模块文档后加载
    </p>
  </div>
</template>

<style scoped>
.shortcut-key {
  min-width: 120px;
  padding: 2px 10px;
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
</style>
