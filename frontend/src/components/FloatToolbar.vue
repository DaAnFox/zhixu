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
  { label: '黄', value: '#FFFBE6' },
  { label: '红', value: '#FFF1F0' },
  { label: '绿', value: '#F6FFED' },
  { label: '蓝', value: '#E6F7FF' },
  { label: '粉', value: '#FFF0F6' },
]

const visible = ref(false)
const pos = ref({ left: -9999, top: -9999 })
const picker = ref<'color' | 'bg' | null>(null)
const toolbarRef = ref<HTMLElement | null>(null)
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

/** 执行引擎命令并保持浮动条贴合选区（引擎异步刷新 DOM，延迟再重查一次） */
function exec(fn: (ed: YuqueEditorRef) => void) {
  if (!props.editorRef) return
  fn(props.editorRef)
  picker.value = null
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
      @mousedown.prevent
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
          class="ft-btn ft-color-btn"
          data-action="color"
          title="文字颜色"
          aria-label="文字颜色"
          @click="togglePicker('color')"
        >
          <FontColorsOutlined />
          <i class="ft-color-bar" />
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
          class="ft-btn ft-color-btn"
          data-action="bg"
          title="高亮颜色"
          aria-label="高亮颜色"
          @click="togglePicker('bg')"
        >
          <HighlightOutlined />
          <i class="ft-bg-bar" />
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
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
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
  border-radius: 6px;
  background: transparent;
  color: #333;
  font-size: 15px;
  cursor: pointer;
  transition: background 0.12s ease;
}

.float-toolbar--dark .ft-btn { color: #e8eaed; }

.ft-btn:hover { background: rgba(0, 0, 0, 0.06); }
.float-toolbar--dark .ft-btn:hover { background: rgba(255, 255, 255, 0.12); }

.ft-color-btn {
  position: relative;
  flex-direction: column;
  gap: 1px;
}

.ft-color-bar,
.ft-bg-bar {
  display: block;
  width: 12px;
  height: 3px;
  border-radius: 2px;
}

.ft-color-bar { background: #333; }
.ft-bg-bar { background: #fff3bf; }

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
  background: #fff;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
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
  border-radius: 6px;
  background: transparent;
  color: #333;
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
</style>
