/**
 * yuque-editor-core 代码块/表格渲染测试
 * 步骤：
 * 1. 打开 doc-tiptap 文档
 * 2. 等编辑器加载
 * 3. 主动调用 editorRef.setContent 注入 HTML
 * 4. 检查 ne-codeblock / ne-table 是否出现，并测量溢出
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5173/#/knowledge'

// 含超长代码行和多列表格的测试 HTML
const TEST_HTML = `
<h1>代码块和表格溢出测试</h1>
<h2>超长代码行测试</h2>
<pre><code class="language-javascript">const veryLongVariableName = "这是一段非常非常长的代码行用于测试代码块是否会出现横向滚动条而不是溢出编辑器边界123456789012345678901234567890123456789012345678901234567890123456789012345678901234567890";</code></pre>
<h2>多行代码测试</h2>
<pre><code class="language-typescript">import { ref, computed, watch } from 'vue'

export function useCounter(initial: number = 0) {
  const count = ref(initial)
  const double = computed(() => count.value * 2)
  function increment() { count.value++ }
  function decrement() { count.value-- }
  return { count, double, increment, decrement }
}</code></pre>
<h2>宽表格测试</h2>
<table>
<tr><th>扩展名</th><th>类型</th><th>说明</th><th>支持嵌套</th><th>默认启用</th><th>导出支持</th><th>版本</th></tr>
<tr><td>Table</td><td>Node</td><td>表格容器节点</td><td>否</td><td>是</td><td>HTML/Markdown/PDF</td><td>v1.0+</td></tr>
<tr><td>TableRow</td><td>Node</td><td>表格行节点</td><td>否</td><td>是</td><td>HTML/Markdown</td><td>v1.0+</td></tr>
<tr><td>TableCell</td><td>Node</td><td>普通单元格</td><td>是</td><td>是</td><td>HTML</td><td>v1.0+</td></tr>
<tr><td>TableHeader</td><td>Node</td><td>表头单元格</td><td>是</td><td>是</td><td>HTML</td><td>v1.0+</td></tr>
</table>
<p>测试结束。</p>
`

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({ viewport: { width: 1600, height: 900 } })
const page = await context.newPage()

const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))

console.log('[1] 导航并清空 localStorage')
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4000)

console.log('[2] 通过 store 打开 doc-tiptap')
const opened = await page.evaluate(async () => {
  const app = document.querySelector('#app').__vue_app__
  const pinia = app.config.globalProperties.$pinia
  const store = pinia._s.get('knowledge')
  await store.loadCategories()
  await store.loadDocuments()
  const target = store.documents.find(d => d.id === 'doc-tiptap')
  if (!target) return { ok: false, docs: store.documents.map(d => d.id) }
  await store.selectDocument(target)
  return { ok: true, title: target.title }
})
console.log('    打开结果:', opened)
await page.waitForTimeout(5000)

console.log('[3] 获取 editorRef 并主动 setContent')
const setContentResult = await page.evaluate(async (html) => {
  // 找到 YuqueRichText 组件实例
  const wrapper = document.querySelector('.editor-wrapper')
  if (!wrapper) return { ok: false, reason: 'no editor-wrapper' }

  // 通过 Vue 组件实例访问 editorRef
  const app = document.querySelector('#app').__vue_app__
  const pinia = app.config.globalProperties.$pinia
  const store = pinia._s.get('knowledge')

  // 尝试通过 Vue 内部 API 找到 YuqueRichText 组件
  // KnowledgeBase.vue 中 ref="editorRef"
  const findComponent = (el) => {
    if (!el) return null
    if (el.__vueParentComponent) {
      let cur = el.__vueParentComponent
      while (cur) {
        if (cur.type?.name === 'YuqueRichText' || cur.type?.__name === 'YuqueRichText') {
          return cur
        }
        cur = cur.parent
      }
    }
    return null
  }

  // 找到 yuque 编辑器 DOM
  const yuqueRoot = wrapper.querySelector('div > div > div')  // editor-wrapper > div(yuque root)
  if (!yuqueRoot) return { ok: false, reason: 'no yuque root', wrapperHTML: wrapper.innerHTML.substring(0, 500) }

  // 用 setupState 上的 editorRef（如果 expose 了）
  // KnowledgeBase.vue: const editorRef = ref<YuqueEditorRef | null>(null)
  // 模板里 ref="editorRef"
  // Vue3 中可以通过组件实例的 refs 访问
  let editorApi = null

  // 尝试遍历 wrapper 内所有元素找 Vue 组件
  const allEls = wrapper.querySelectorAll('*')
  for (const el of allEls) {
    const comp = el.__vueParentComponent
    if (comp && (comp.type?.name === 'YuqueRichText' || comp.type?.__name === 'YuqueRichText')) {
      // expose 的 API 在 setupState
      editorApi = comp.setupState
      break
    }
  }

  if (!editorApi) return { ok: false, reason: 'no editorApi found' }

  // 调用 setContent
  try {
    editorApi.setContent(html, 'text/html')
    return { ok: true, hasApi: true, apiKeys: Object.keys(editorApi) }
  } catch (e) {
    return { ok: false, reason: e.message, stack: e.stack }
  }
}, TEST_HTML)
console.log('    setContent 结果:', setContentResult)

await page.waitForTimeout(4000)

console.log('[4] 测量 ne-codeblock / ne-table / 溢出情况')
const measure = await page.evaluate(() => {
  const r = {
    neEngineExists: !!document.querySelector('.ne-engine'),
    neEngineChildrenCount: 0,
    neEngineInnerHTMLLength: 0,
    neEngineInnerHTMLPreview: '',
    codeblockCount: 0,
    tableCount: 0,
    nativePreCount: document.querySelectorAll('pre').length,
    nativeTableCount: document.querySelectorAll('table').length,
    nativeCodeCount: document.querySelectorAll('code').length,
    codeblocks: [],
    tables: [],
    overflowChain: []
  }

  const engine = document.querySelector('.ne-engine')
  if (engine) {
    r.neEngineChildrenCount = engine.children.length
    r.neEngineInnerHTMLLength = engine.innerHTML.length
    r.neEngineInnerHTMLPreview = engine.innerHTML.substring(0, 2000)
  }

  // 代码块
  const codeblocks = document.querySelectorAll('ne-codeblock, .ne-codeblock')
  r.codeblockCount = codeblocks.length
  codeblocks.forEach((cb, i) => {
    if (i >= 5) return
    r.codeblocks.push({
      tag: cb.tagName,
      class: cb.className,
      sw: cb.scrollWidth, cw: cb.clientWidth, ow: cb.offsetWidth,
      ox: getComputedStyle(cb).overflowX,
      mw: getComputedStyle(cb).maxWidth,
      isOverflow: cb.scrollWidth > cb.clientWidth + 1,
      childCount: cb.children.length,
      childrenInfo: Array.from(cb.children).map(c => ({
        tag: c.tagName, class: (c.className || '').substring(0, 80),
        sw: c.scrollWidth, cw: c.clientWidth
      }))
    })
  })

  // 表格
  const tables = document.querySelectorAll('ne-table, .ne-table, table')
  r.tableCount = tables.length
  tables.forEach((t, i) => {
    if (i >= 5) return
    const p = t.parentElement
    r.tables.push({
      tag: t.tagName, class: t.className,
      sw: t.scrollWidth, cw: t.clientWidth, ow: t.offsetWidth,
      isOverflow: t.scrollWidth > t.clientWidth + 1,
      parentTag: p?.tagName, parentClass: p?.className?.substring(0, 80),
      parentOx: p ? getComputedStyle(p).overflowX : null,
      parentSw: p?.scrollWidth, parentCw: p?.clientWidth,
      cols: t.querySelectorAll('tr:first-child td, tr:first-child th').length
    })
  })

  // 溢出链：从 editor-wrapper 到 ne-engine 逐层记录
  const wrapper = document.querySelector('.editor-wrapper')
  if (wrapper) {
    let cur = wrapper
    let depth = 0
    while (cur && depth < 20) {
      r.overflowChain.push({
        depth,
        tag: cur.tagName,
        class: (cur.className || '').toString().substring(0, 80),
        sw: cur.scrollWidth,
        cw: cur.clientWidth,
        isOverflow: cur.scrollWidth > cur.clientWidth + 1,
        ox: getComputedStyle(cur).overflowX
      })
      // 优先进入 ne-editor-wrap-content → ne-engine 方向
      const next = cur.querySelector('.ne-editor-wrap-content') ||
                   cur.querySelector('.ne-engine-box') ||
                   cur.querySelector('.ne-engine') ||
                   cur.querySelector('.ne-editor-wrap') ||
                   cur.querySelector('.ne-editor-body') ||
                   cur.querySelector('.ne-editor') ||
                   cur.firstElementChild
      if (next === cur) break
      cur = next
      depth++
    }
  }

  return r
})

console.log('\n[5] 测量结果:')
console.log('    ne-engine 存在:', measure.neEngineExists)
console.log('    ne-engine 子节点数:', measure.neEngineChildrenCount)
console.log('    ne-engine innerHTML 长度:', measure.neEngineInnerHTMLLength)
console.log('    ne-engine innerHTML 预览(前500字符):')
console.log('    ' + measure.neEngineInnerHTMLPreview.substring(0, 500).replace(/\n/g, '\n    '))
console.log('\n    代码块数量:', measure.codeblockCount, '(原生 pre:', measure.nativePreCount, ')')
console.log('    表格数量:', measure.tableCount, '(原生 table:', measure.nativeTableCount, ')')
console.log('\n[6] 代码块详情:')
measure.codeblocks.forEach(cb => console.log('   ', JSON.stringify(cb)))
console.log('\n[7] 表格详情:')
measure.tables.forEach(t => console.log('   ', JSON.stringify(t)))
console.log('\n[8] 溢出链（从 editor-wrapper 到 ne-engine）:')
measure.overflowChain.forEach(o => console.log(`    depth ${o.depth} <${o.tag}> class="${o.class}" sw=${o.sw} cw=${o.cw} overflow=${o.isOverflow} ox=${o.ox}`))

console.log('\n[9] 控制台错误:')
errors.forEach(e => console.log('   ', e))

// 截图
await page.screenshot({ path: 'scout-after-setcontent.png', fullPage: false })
console.log('\n[10] 截图: scout-after-setcontent.png')

writeFileSync('scout-after-setcontent.json', JSON.stringify({ opened, setContentResult, measure, errors }, null, 2), 'utf-8')
console.log('[11] 完整结果: scout-after-setcontent.json')

await browser.close()
console.log('\n=== 完成 ===')
