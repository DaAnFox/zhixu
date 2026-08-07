<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'
import {
  BoldOutlined,
  ItalicOutlined,
  UnderlineOutlined,
  StrikethroughOutlined,
  FontColorsOutlined,
  HighlightOutlined,
  ClearOutlined,
} from '@ant-design/icons-vue'
import type { YuqueEditorRef } from 'yuque-editor-core/editor'

/** 引擎实例（由知识模块传入；编辑器重建后自动更新） */
const props = defineProps<{
  editorRef: YuqueEditorRef | null
  dark?: boolean
}>()

/** 文字颜色（与快捷键色板一致；reset 表示恢复引擎默认色） */
const TEXT_COLORS = [
  { label: '默认', value: '#333333', reset: true },
  { label: '红', value: '#E54D42' },
  { label: '黄', value: '#F6B00B' },
  { label: '绿', value: '#5FB236' },
  { label: '蓝', value: '#1890FF' },
  { label: '紫', value: '#722ED1' },
]

/** 高亮背景色（与快捷键色板一致；reset 表示清除背景色） */
const BG_COLORS = [
  { label: '默认', value: '#FFFFFF', reset: true },
  { label: '黄', value: '#FFD666' },
  { label: '红', value: '#FFA39E' },
  { label: '绿', value: '#95DE64' },
  { label: '蓝', value: '#69B1FF' },
  { label: '粉', value: '#FF85C0' },
]

const visible = ref(false)
const pos = ref({ left: -9999, top: -9999 })
const picker = ref<'color' | 'bg' | null>(null)
const toolbarRef = ref<HTMLElement | null>(null)
const hintMsg = ref('')
let hintTimer: ReturnType<typeof setTimeout> | null = null
let rafId = 0

/** rAF 合并高频事件（selectionchange / scroll / resize），避免频繁布局抖动 */
function scheduleUpdate() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    place()
  })
}

/** 判断当前选区是否有效：非折叠、有实际文字、位于引擎内部 */
function getActiveSelection(): DOMRect | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  if (!range.toString().trim()) return null
  const engine = document.querySelector('.ne-engine')
  if (!engine || !engine.contains(range.commonAncestorContainer)) return null
  const rect = range.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  return rect
}

/**
 * 定位：fixed 相对视口，显示在选区上方水平居中；
 * 上方放不下时翻到选区下方；水平方向钳制在视口内不越界。
 */
function place() {
  const rect = getActiveSelection()
  if (!rect || !props.editorRef) {
    visible.value = false
    return
  }
  const el = toolbarRef.value
  if (!el) {
    // 首次显示：先渲染再测量重定位（两个 rAF 保证 DOM 与样式就绪）
    pos.value = { left: -9999, top: -9999 }
    visible.value = true
    requestAnimationFrame(() => requestAnimationFrame(place))
    return
  }
  const w = el.offsetWidth || 240
  const h = el.offsetHeight || 40
  let top = rect.top - h - 8
  if (top < 8) top = rect.bottom + 8
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, window.innerWidth - w - 8))
  pos.value = { left: Math.round(left), top: Math.round(top) }
  visible.value = true
}

/** 保存当前选区（含 Range 克隆与文本，用于命令后恢复，防止引擎折叠选区/光标跳走） */
function saveSelection(): { range: Range | null; text: string } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  const engine = document.querySelector('.ne-engine')
  if (!engine || !engine.contains(range.commonAncestorContainer)) return null
  return { range: range.cloneRange(), text: range.toString() }
}

/** 恢复选区：优先用保存的 Range 克隆；节点失效时按文本在引擎内重建 */
function restoreSelection(saved: { range: Range | null; text: string } | null) {
  if (!saved) return
  const sel = window.getSelection()
  if (!sel) return
  try {
    if (saved.range) {
      sel.removeAllRanges()
      sel.addRange(saved.range)
      if (sel.toString().length > 0) return
    }
  } catch {
    // DOM 被引擎重建，Range 引用失效，走文本重建
  }
  const engine = document.querySelector('.ne-engine')
  if (!engine || !saved.text) return
  const walker = document.createTreeWalker(engine, NodeFilter.SHOW_TEXT)
  let node: Node | null
  while ((node = walker.nextNode())) {
    const t = node.textContent || ''
    const idx = t.indexOf(saved.text)
    if (idx >= 0) {
      const range = document.createRange()
      range.setStart(node, idx)
      range.setEnd(node, idx + saved.text.length)
      sel.removeAllRanges()
      sel.addRange(range)
      return
    }
  }
}

/** 检测选区是否包含行内代码（ne-code/code），命中时引擎格式命令会错乱，需防护 */
function selectionHasCode(): boolean {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false
  const range = sel.getRangeAt(0)
  const root = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
    ? range.commonAncestorContainer as Element
    : range.commonAncestorContainer.parentElement
  if (!root) return false
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT)
  let el: Node | null
  while ((el = walker.nextNode())) {
    const e = el as Element
    const isCode = e.tagName === 'NE-CODE' || (typeof e.classList !== 'undefined' && e.classList.contains('ne-code'))
    if (isCode && range.intersectsNode(e)) return true
  }
  return false
}

/** 显示轻提示（含代码选区被拦截时，短暂提示用户） */
function showHint(text: string) {
  hintMsg.value = text
  if (hintTimer) clearTimeout(hintTimer)
  hintTimer = setTimeout(() => {
    hintMsg.value = ''
  }, 1800)
}

/**
 * 执行引擎命令：
 * - 含行内代码选区：引擎命令会错乱（格式应用到文档开头、光标跳走、污染文档），直接拦截并提示
 * - 普通选区：命令前后保存/恢复选区，防止引擎折叠选区导致浮动条消失
 */
function exec(fn: (ed: YuqueEditorRef) => void) {
  if (!props.editorRef) return
  if (selectionHasCode()) {
    picker.value = null
    showHint('选区包含代码，请分两次选择')
    return
  }
  const saved = saveSelection()
  fn(props.editorRef)
  picker.value = null
  restoreSelection(saved)
  scheduleUpdate()
  setTimeout(scheduleUpdate, 150)
}

function togglePicker(kind: 'color' | 'bg') {
  picker.value = picker.value === kind ? null : kind
}

watch(() => props.editorRef, () => scheduleUpdate())

onMounted(() => {
  document.addEventListener('selectionchange', scheduleUpdate)
  // 捕获阶段监听所有滚动（含引擎内部滚动容器），rAF 合并后重定位
  document.addEventListener('scroll', scheduleUpdate, { capture: true, passive: true })
  window.addEventListener('resize', scheduleUpdate)
})

onUnmounted(() => {
  if (rafId) cancelAnimationFrame(rafId)
  if (hintTimer) clearTimeout(hintTimer)
  document.removeEventListener('selectionchange', scheduleUpdate)
  document.removeEventListener('scroll', scheduleUpdate, { capture: true })
  window.removeEventListener('resize', scheduleUpdate)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      ref="toolbarRef"
      class="float-toolbar"
      :class="{ 'float-toolbar--dark': dark }"
      :style="{ left: pos.left + 'px', top: pos.top + 'px' }"
      @mousedown.prevent.stop
      @pointerdown.prevent.stop
    >
      <button
        class="ft-btn"
        data-action="bold"
        title="加粗"
        aria-label="加粗"
        @click="exec(ed => ed.setBold())"
      ><BoldOutlined /></button>
      <button
        class="ft-btn"
        data-action="italic"
        title="斜体"
        aria-label="斜体"
        @click="exec(ed => ed.setItalic())"
      ><ItalicOutlined /></button>
      <button
        class="ft-btn"
        data-action="underline"
        title="下划线"
        aria-label="下划线"
        @click="exec(ed => ed.setUnderline())"
      ><UnderlineOutlined /></button>
      <button
        class="ft-btn"
        data-action="strike"
        title="删除线"
        aria-label="删除线"
        @click="exec(ed => ed.setStrikethrough())"
      ><StrikethroughOutlined /></button>

      <span class="ft-divider" />

      <div class="ft-picker-wrap">
        <button
          class="ft-btn"
          data-action="color"
          title="文字颜色"
          aria-label="文字颜色"
          @click="togglePicker('color')"
        >
          <FontColorsOutlined />
        </button>
        <div v-if="picker === 'color'" class="ft-picker">
          <button
            v-for="c in TEXT_COLORS"
            :key="c.label"
            class="ft-picker-item"
            @click="exec(ed => c.reset ? ed.clearColor() : ed.setColor(c.value))"
          >
            <i class="ft-swatch" :style="{ background: c.reset ? '#333' : c.value }" />{{ c.label }}
          </button>
        </div>
      </div>

      <div class="ft-picker-wrap">
        <button
          class="ft-btn"
          data-action="bg"
          title="高亮颜色"
          aria-label="高亮颜色"
          @click="togglePicker('bg')"
        >
          <HighlightOutlined />
        </button>
        <div v-if="picker === 'bg'" class="ft-picker">
          <button
            v-for="c in BG_COLORS"
            :key="c.label"
            class="ft-picker-item"
            @click="exec(ed => c.reset ? ed.clearBgColor() : ed.setBgColor(c.value))"
          >
            <i class="ft-swatch" :style="{ background: c.value }" />{{ c.label }}
          </button>
        </div>
      </div>

      <span class="ft-divider" />

      <button
        class="ft-btn"
        data-action="clear"
        title="清除格式"
        aria-label="清除格式"
        @click="exec(ed => ed.clearFormat())"
      ><ClearOutlined /></button>

      <div v-if="hintMsg" class="ft-hint" role="status">{{ hintMsg }}</div>
    </div>
  </Teleport>
</template>

<style scoped>
.float-toolbar {
  position: fixed;
  z-index: 2000;
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 6px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  animation: ft-pop 0.12s ease-out;
}

.float-toolbar--dark {
  background: #2b2f36;
  border-color: rgba(255, 255, 255, 0.12);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
}

@keyframes ft-pop {
  from { opacity: 0; transform: translateY(4px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .float-toolbar { animation: none; }
}

.ft-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-size: 15px;
  cursor: pointer;
  transition: background 0.12s ease;
}

.float-toolbar--dark .ft-btn { color: #e8eaed; }

.ft-btn:hover { background: rgba(0, 0, 0, 0.06); }
.float-toolbar--dark .ft-btn:hover { background: rgba(255, 255, 255, 0.12); }

.ft-divider {
  width: 1px;
  height: 16px;
  margin: 0 4px;
  background: rgba(0, 0, 0, 0.1);
}

.float-toolbar--dark .ft-divider { background: rgba(255, 255, 255, 0.16); }

.ft-picker-wrap { position: relative; }

.ft-picker {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-2);
  white-space: nowrap;
}

.float-toolbar--dark .ft-picker {
  background: #2b2f36;
  border-color: rgba(255, 255, 255, 0.12);
}

.ft-picker-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--ink);
  font-size: 12px;
  cursor: pointer;
}

.float-toolbar--dark .ft-picker-item { color: #e8eaed; }

.ft-picker-item:hover { background: rgba(0, 0, 0, 0.06); }
.float-toolbar--dark .ft-picker-item:hover { background: rgba(255, 255, 255, 0.12); }

.ft-swatch {
  display: inline-block;
  width: 12px;
  height: 12px;
  border-radius: 3px;
  border: 1px solid rgba(0, 0, 0, 0.15);
}

.ft-hint {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 10px;
  background: rgba(0, 0, 0, 0.78);
  color: #fff;
  font-size: 12px;
  line-height: 1.4;
  border-radius: 6px;
  white-space: nowrap;
  z-index: 2001;
  pointer-events: none;
}
</style>
