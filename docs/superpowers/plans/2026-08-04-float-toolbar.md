# 选中文字浮动格式工具栏 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在知识模块编辑器中实现"选中文字即弹出浮动格式工具栏"（参考幕布），支持加粗/斜体/下划线/删除线/文字颜色/高亮/清除格式；滚动时跟随选区；可通过设置开关；实现与引擎低耦合。

**Architecture:** 新建独立组件 `FloatToolbar.vue`，通过 `position: fixed` + 选区矩形实时定位到选区上方居中；监听原生 `selectionchange`/`scroll`/`resize`（rAF 合并）重算位置，不侵入引擎 DOM。设置项为 knowledge 模块的 boolean 开关（默认开启），KnowledgeBase 只新增一行挂载与一个 computed。

**Tech Stack:** Vue 3 `<script setup>`、TypeScript、Ant Design 图标、引擎公开 API（`setBold/setItalic/setUnderline/setStrikethrough/setColor/setBgColor/clearColor/clearBgColor/clearFormat`）、Playwright 回归测试。

---

## 文件结构

- 创建 `frontend/src/components/FloatToolbar.vue` —— 浮动条组件（定位/显示逻辑/按钮/色板全部内聚，不依赖 KnowledgeBase 内部状态，仅接收 `editorRef` 与 `dark`）
- 修改 `frontend/src/config/settings-schema.ts` —— 增加 `floatToolbar` boolean 设置项并挂到"知识 → 编辑器"树节点
- 修改 `frontend/src/views/KnowledgeBase.vue` —— import 组件、加 `floatToolbarEnabled` computed、模板挂载一行
- 创建 `frontend/tests/float-toolbar.mjs` —— Playwright 行为测试（R6-R9）
- 修改 `frontend/tests/knowledge-regression.mjs` —— 不变（独立测试文件，避免互相干扰）

---

### Task 1: 编写浮动工具栏行为测试（RED）

**Files:**
- Create: `frontend/tests/float-toolbar.mjs`

- [ ] **Step 1: 创建测试文件**

```js
/**
 * 浮动格式工具栏回归测试（运行前提：frontend dev server 已启动在 5173）
 * 覆盖：
 *   R6 选中文字 → 浮动条显示在选区上方
 *   R7 点击加粗 → 选区文字变粗且编辑器未失焦
 *   R8 滚动 → 浮动条跟随选区重定位且仍可见
 *   R9 设置关闭 → 选中文字不显示浮动条
 */
import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:5173/#/knowledge';
let frontendExpanded = false;

async function openDocByTitle(page, titlePart) {
  const subCats = page.locator('.tree-item.cat-item.level-2');
  const n = await subCats.count();
  for (let j = 0; j < n; j++) {
    const label = (await subCats.nth(j).locator('.tree-label').textContent()) || '';
    if (label === '前端') {
      if (!frontendExpanded) {
        await subCats.nth(j).click();
        await page.waitForTimeout(200);
        frontendExpanded = true;
      }
      const docs = page.locator('.tree-item.doc-item');
      const m = await docs.count();
      for (let k = 0; k < m; k++) {
        const title = (await docs.nth(k).locator('.tree-label').textContent()) || '';
        if (title.includes(titlePart)) {
          await docs.nth(k).click();
          return title;
        }
      }
    }
  }
  return null;
}

async function reset(page) {
  await page.evaluate(() => {
    localStorage.removeItem('zhixu-mock-data');
    localStorage.removeItem('zhixu-settings-data');
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
}

/** 打开 Vue 3 文档并等待编辑器就绪 */
async function openVue3Doc(page) {
  await reset(page);
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
}

/** 在第一个有文字的正文段落中：点击 → End → Shift+Home 整行选中 */
async function selectFirstLine(page) {
  const p = page.locator('.ne-engine ne-p').first();
  const box = await p.boundingBox();
  await page.mouse.click(box.x + 80, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.keyboard.press('End');
  await page.keyboard.down('Shift');
  await page.keyboard.press('Home');
  await page.keyboard.up('Shift');
  await page.waitForTimeout(400);
}

async function selRect(page) {
  return page.evaluate(() => {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0).getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height, bottom: r.bottom, text: sel.toString() };
  });
}

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? '✅' : '❌'} ${name} ${detail}`);
  if (!ok) failures++;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(BASE, { waitUntil: 'networkidle' });

  // ── R6: 选中文字 → 浮动条显示在选区上方 ──
  await openVue3Doc(page);
  await selectFirstLine(page);
  const tb6 = await page.locator('.float-toolbar').boundingBox();
  const sr6 = await selRect(page);
  check('R6 选中文字后浮动条可见', !!tb6 && !!sr6, sr6 ? `text="${sr6.text.slice(0, 12)}"` : 'no-selection');
  check('R6 浮动条位于选区上方', !!tb6 && !!sr6 && tb6.y + tb6.height <= sr6.top + 2, tb6 ? `tb.bottom=${(tb6.y + tb6.height).toFixed(0)} sel.top=${sr6?.top.toFixed(0)}` : '');

  // ── R7: 点击加粗 → 字重变粗且编辑器未失焦 ──
  await page.locator('.float-toolbar [data-action="bold"]').first().click();
  await page.waitForTimeout(500);
  const r7 = await page.evaluate(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const el = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    const weight = el ? getComputedStyle(el).fontWeight : '';
    const focusedInEngine = !!document.querySelector('.ne-engine')?.contains(document.activeElement);
    return { weight, focusedInEngine };
  });
  check('R7 加粗后选区字重为 bold', r7.weight === 'bold' || r7.weight === '700', `weight=${r7.weight}`);
  check('R7 点击后编辑器仍聚焦', r7.focusedInEngine, JSON.stringify(r7));

  // ── R8: 滚动 → 浮动条跟随选区 ──
  const before = await page.locator('.float-toolbar').boundingBox();
  const srBefore = await selRect(page);
  const engineBox = await page.locator('.ne-engine').boundingBox();
  await page.mouse.move(engineBox.x + engineBox.width / 2, engineBox.y + engineBox.height / 2);
  await page.mouse.wheel(0, 260);
  await page.waitForTimeout(500);
  const after = await page.locator('.float-toolbar').boundingBox();
  const srAfter = await selRect(page);
  check('R8 滚动后浮动条仍可见', !!after && !!srAfter);
  check('R8 浮动条跟随选区移动', !!after && !!srAfter && srAfter.top < srBefore.top && after.y + after.height <= srAfter.top + 2,
    `sel.top ${srBefore?.top.toFixed(0)}→${srAfter?.top.toFixed(0)} tb.y=${after?.y.toFixed(0)}`);

  // ── R9: 设置关闭 → 不显示浮动条 ──
  await page.evaluate(() => {
    localStorage.setItem('zhixu-settings-data', JSON.stringify({ 'knowledge.floatToolbar': 'false' }));
  });
  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForTimeout(800);
  frontendExpanded = false;
  await openDocByTitle(page, 'Vue 3');
  await page.waitForSelector('.ne-editor', { timeout: 15000 });
  await page.waitForTimeout(2500);
  await selectFirstLine(page);
  const count9 = await page.locator('.float-toolbar').count();
  check('R9 关闭设置后选中文字不显示浮动条', count9 === 0, `count=${count9}`);

  await browser.close();
  console.log(failures === 0 ? '\n全部通过' : `\n${failures} 项失败`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
```

- [ ] **Step 2: 启动 dev server 并运行测试确认失败**

前置：dev server 需运行在 5173（见 Task 4 Step 1）。

Run: `node frontend/tests/float-toolbar.mjs`
Expected: R6 失败，`.float-toolbar` 不存在（`count=0` / boundingBox null）

---

### Task 2: 实现 FloatToolbar.vue（GREEN）

**Files:**
- Create: `frontend/src/components/FloatToolbar.vue`

- [ ] **Step 1: 创建组件（完整代码）**

```vue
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

/** rAF 合并高频事件（selectionchange / scroll / resize） */
function scheduleUpdate() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    updatePosition()
  })
}

/** 判断当前选区是否有效（非折叠、有文字、位于引擎内） */
function getActiveSelection(): { rect: DOMRect } | null {
  const sel = window.getSelection()
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  if (!range.toString().trim()) return null
  const engine = document.querySelector('.ne-engine')
  if (!engine || !engine.contains(range.commonAncestorContainer)) return null
  const rect = range.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return null
  return { rect }
}

/** 根据选区矩形计算浮动条位置（上方居中，放不下翻到下方，水平不越界） */
function place() {
  const active = getActiveSelection()
  if (!active || !props.editorRef) {
    visible.value = false
    return
  }
  const el = toolbarRef.value
  const rect = active.rect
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

function updatePosition() {
  if (!visible.value) {
    place()
    return
  }
  // 已显示：直接按当前选区重定位
  place()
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
```

- [ ] **Step 2: 运行测试验证通过**

Run: `node frontend/tests/float-toolbar.mjs`
Expected: R6-R8 通过

---

### Task 3: 设置项 + 知识模块集成

**Files:**
- Modify: `frontend/src/config/settings-schema.ts`
- Modify: `frontend/src/views/KnowledgeBase.vue`

- [ ] **Step 1: settings-schema.ts 增加 boolean 设置项**

在 `settingSections` 的 knowledge items 数组末尾（`fullscreen` 项之后）追加：

```ts
      { key: 'floatToolbar', label: '选中文字浮动工具栏', description: '选中文字后显示浮动格式工具条（加粗/颜色/高亮等），类似幕布', type: 'boolean', booleanDefault: true },
```

并将 `settingsTree` 中 `knowledge.editor` 节点的 items 改为：

```ts
      { id: 'knowledge.editor', label: '编辑器', module: 'knowledge', items: ['darkMode', 'defaultFontSize', 'fullscreen', 'floatToolbar'] },
```

- [ ] **Step 2: KnowledgeBase.vue 引入组件并挂载**

import 区（第 5 行附近）追加：

```ts
import FloatToolbar from '../components/FloatToolbar.vue'
```

编辑器设置 computed 区（`editorFontSize` 之后）追加：

```ts
/** 选中文字浮动工具栏开关（默认开启） */
const floatToolbarEnabled = computed(() => settings.getValue('knowledge', 'floatToolbar') !== 'false')
```

模板 `.editor-body-row` 内、`.editor-scroll-wrap` 结束标签之后追加：

```vue
            <FloatToolbar
              v-if="store.activeTabId && floatToolbarEnabled"
              :editor-ref="editorRef"
              :dark="editorDarkMode"
            />
```

- [ ] **Step 3: 运行测试验证全部通过**

Run: `node frontend/tests/float-toolbar.mjs`
Expected: R6-R9 全部通过

---

### Task 4: 完整回归与构建

**Files:** 无（仅运行命令）

- [ ] **Step 1: 启动 dev server（如未运行）**

Run: `npm run dev`（工作目录 `frontend`，需要权限升级）
Expected: Vite 监听 5173

- [ ] **Step 2: 跑既有回归 R1-R5**

Run: `node frontend/tests/knowledge-regression.mjs`
Expected: R1-R5 全部通过（确保浮动条未破坏原有编辑器行为）

- [ ] **Step 3: 类型检查**

Run: `npx vue-tsc --noEmit`（工作目录 `frontend`）
Expected: 无类型错误

- [ ] **Step 4: 构建 exe**

Run: `wails build`（项目根目录）
Expected: 构建成功，exe 输出到 `build/bin/`

- [ ] **Step 5: 提交**

```bash
git add frontend/src/components/FloatToolbar.vue frontend/tests/float-toolbar.mjs frontend/src/config/settings-schema.ts frontend/src/views/KnowledgeBase.vue docs/superpowers/plans/2026-08-04-float-toolbar.md
git commit -m "feat: 知识编辑器选中文字浮动格式工具栏（可设置开关、滚动跟随、低耦合）"
```

---

## 自审

1. **Spec 覆盖**：按钮集合（加粗/斜体/下划线/删除线/颜色/高亮/清除格式）= Task 2；滚动跟随 = Task 2 的 scroll 监听 + fixed 重算；设置开关 = Task 3；低耦合 = 独立组件 + Teleport，KnowledgeBase 仅 3 处小改动。
2. **占位符扫描**：所有步骤含完整代码与命令。
3. **类型一致性**：`editorRef` prop 类型与 KnowledgeBase 中 `ref<YuqueEditorRef | null>` 一致；设置 key `floatToolbar` 在 schema / computed / 测试三处一致；`data-action` 与测试选择器一致。
