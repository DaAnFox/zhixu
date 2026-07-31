/**
 * 主动调用 editorRef.setContent 验证 yuque-editor-core 能否渲染 ne-codeblock/ne-table
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5173/#/knowledge'

const TEST_HTML = `
<h1>代码块和表格溢出测试</h1>
<h2>超长代码行测试（应触发横向滚动）</h2>
<pre><code class="language-javascript">// 这是一段超长的代码行，必须超过编辑器宽度触发横向滚动条，而不是撑破容器边界
const veryLongVariableNameThatShouldTriggerHorizontalScrollbar = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
function someVeryLongFunctionName(parameterOne, parameterTwo, parameterThree, parameterFour, parameterFive, parameterSix, parameterSeven) {
  return parameterOne + parameterTwo + parameterThree + parameterFour + parameterFive + parameterSix + parameterSeven;
}</code></pre>
<h2>宽表格测试（多列+长文本应触发横向滚动）</h2>
<table>
<tr><th>扩展名称</th><th>节点类型</th><th>详细说明</th><th>是否支持嵌套</th><th>默认是否启用</th><th>导出格式支持</th><th>引入版本号</th><th>性能影响评估</th></tr>
<tr><td>Table表格容器</td><td>Node节点</td><td>用于容纳所有表格行的最外层容器节点</td><td>否</td><td>是</td><td>HTML/Markdown/PDF</td><td>v1.0+</td><td>低</td></tr>
<tr><td>TableRow表格行</td><td>Node节点</td><td>表示表格中的一行，包含若干单元格</td><td>否</td><td>是</td><td>HTML/Markdown</td><td>v1.0+</td><td>低</td></tr>
<tr><td>TableCell普通单元格</td><td>Node节点</td><td>表格中的普通数据单元格，支持任意内联内容</td><td>是</td><td>是</td><td>HTML</td><td>v1.0+</td><td>低</td></tr>
<tr><td>TableHeader表头单元格</td><td>Node节点</td><td>表格头部单元格，通常加粗居中显示</td><td>是</td><td>是</td><td>HTML</td><td>v1.0+</td><td>低</td></tr>
</table>
<p>测试结束。</p>
`

const browser = await chromium.launch({ headless: true })
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } })
const page = await ctx.newPage()

const errors = []
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message))

console.log('[1] 导航')
await page.goto(BASE, { waitUntil: 'domcontentloaded' })
await page.evaluate(() => localStorage.clear())
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(4000)

console.log('[2] 打开 doc-tiptap')
await page.evaluate(async () => {
  const app = document.querySelector('#app').__vue_app__
  const store = app.config.globalProperties.$pinia._s.get('knowledge')
  await store.loadCategories()
  await store.loadDocuments()
  const target = store.documents.find(d => d.id === 'doc-tiptap')
  await store.selectDocument(target)
})
await page.waitForTimeout(5000)

console.log('[3] 找到 YuqueRichText 组件实例并打印其结构')
const compInfo = await page.evaluate(() => {
  const wrapper = document.querySelector('.editor-wrapper')
  if (!wrapper) return { ok: false, reason: 'no wrapper' }

  // 遍历 wrapper 内所有元素，找 YuqueRichText 组件
  const allEls = wrapper.querySelectorAll('*')
  for (const el of allEls) {
    const comp = el.__vueParentComponent
    if (comp && (comp.type?.name === 'YuqueRichText' || comp.type?.__name === 'YuqueRichText')) {
      // 找到了
      const info = {
        ok: true,
        uid: comp.uid,
        typeName: comp.type?.name || comp.type?.__name,
        hasExposed: !!comp.exposed,
        exposedKeys: comp.exposed ? Object.keys(comp.exposed) : [],
        hasSetupState: !!comp.setupState,
        setupStateKeys: comp.setupState ? Object.keys(comp.setupState) : [],
        // 检查 proxy
        hasProxy: !!comp.proxy,
        proxyKeys: comp.proxy ? Object.keys(comp.proxy) : null,
        // 检查 renderState
        hasRenderCtx: !!comp.render?.ctx
      }
      // 尝试通过 exposed 调用 setContent
      if (comp.exposed && comp.exposed.setContent) {
        info.exposedSetContentType = typeof comp.exposed.setContent
      }
      return info
    }
  }
  return { ok: false, reason: 'YuqueRichText not found' }
})
console.log('    组件信息:', JSON.stringify(compInfo, null, 2))

console.log('\n[4] 通过 comp.exposed.setContent 注入测试 HTML')
const injectResult = await page.evaluate(async (html) => {
  const wrapper = document.querySelector('.editor-wrapper')
  const allEls = wrapper.querySelectorAll('*')
  for (const el of allEls) {
    const comp = el.__vueParentComponent
    if (comp && (comp.type?.name === 'YuqueRichText' || comp.type?.__name === 'YuqueRichText')) {
      if (!comp.exposed) return { ok: false, reason: 'no exposed', keys: [] }
      if (typeof comp.exposed.setContent !== 'function') {
        return { ok: false, reason: 'setContent is not function', keys: Object.keys(comp.exposed) }
      }
      try {
        comp.exposed.setContent(html, 'text/html')
        // 等 100ms 让 React 渲染
        await new Promise(r => setTimeout(r, 500))
        return { ok: true }
      } catch (e) {
        return { ok: false, reason: e.message, stack: e.stack }
      }
    }
  }
  return { ok: false, reason: 'not found' }
}, TEST_HTML)
console.log('    注入结果:', injectResult)

await page.waitForTimeout(5000)

console.log('\n[5] 测量渲染结果')
const measure = await page.evaluate(() => {
  const r = {
    neEngineExists: !!document.querySelector('.ne-engine'),
    neEngineChildrenCount: 0,
    neEngineInnerHTMLPreview: '',
    codeblockCount: 0,
    tableCount: 0,
    nativePreCount: document.querySelectorAll('pre').length,
    nativeTableCount: document.querySelectorAll('table').length,
    codeblocks: [],
    tables: [],
    overflowChain: []
  }

  const engine = document.querySelector('.ne-engine')
  if (engine) {
    r.neEngineChildrenCount = engine.children.length
    r.neEngineInnerHTMLPreview = engine.innerHTML.substring(0, 3000)
  }

  const codeblocks = document.querySelectorAll('ne-codeblock, .ne-codeblock')
  r.codeblockCount = codeblocks.length
  codeblocks.forEach((cb, i) => {
    if (i >= 5) return
    const inner = cb.querySelector('.CodeMirror, .ne-codeblock-content')
    r.codeblocks.push({
      tag: cb.tagName, class: cb.className,
      sw: cb.scrollWidth, cw: cb.clientWidth, ow: cb.offsetWidth,
      ox: getComputedStyle(cb).overflowX, mw: getComputedStyle(cb).maxWidth,
      isOverflow: cb.scrollWidth > cb.clientWidth + 1,
      childCount: cb.children.length,
      innerTag: inner?.tagName, innerClass: inner?.className?.substring(0, 80),
      innerSw: inner?.scrollWidth, innerCw: inner?.clientWidth,
      childrenInfo: Array.from(cb.children).map(c => ({
        tag: c.tagName, class: (c.className || '').substring(0, 60),
        sw: c.scrollWidth, cw: c.clientWidth
      }))
    })
  })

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

  // 溢出链
  const wrapper = document.querySelector('.editor-wrapper')
  if (wrapper) {
    let cur = wrapper, depth = 0
    while (cur && depth < 20) {
      r.overflowChain.push({
        depth, tag: cur.tagName,
        class: (cur.className || '').toString().substring(0, 80),
        sw: cur.scrollWidth, cw: cur.clientWidth,
        isOverflow: cur.scrollWidth > cur.clientWidth + 1,
        ox: getComputedStyle(cur).overflowX
      })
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

console.log('\n[6] 测量结果:')
console.log('    ne-engine 存在:', measure.neEngineExists)
console.log('    ne-engine 子节点数:', measure.neEngineChildrenCount)
console.log('    ne-engine innerHTML 预览(前1000字符):')
console.log('    ' + measure.neEngineInnerHTMLPreview.substring(0, 1000).replace(/\n/g, '\n    '))
console.log('\n    代码块数量:', measure.codeblockCount, '(原生 pre:', measure.nativePreCount, ')')
console.log('    表格数量:', measure.tableCount, '(原生 table:', measure.nativeTableCount, ')')
console.log('\n[7] 代码块详情:')
measure.codeblocks.forEach(cb => console.log('   ', JSON.stringify(cb)))
console.log('\n[8] 表格详情:')
measure.tables.forEach(t => console.log('   ', JSON.stringify(t)))
console.log('\n[9] 溢出链:')
measure.overflowChain.forEach(o => console.log(`    depth ${o.depth} <${o.tag}> "${o.class}" sw=${o.sw} cw=${o.cw} overflow=${o.isOverflow} ox=${o.ox}`))

console.log('\n[10] 控制台错误:', errors.length, '条')
errors.forEach(e => console.log('   ', e))

await page.screenshot({ path: 'scout-after-inject.png', fullPage: false })
console.log('\n[11] 截图: scout-after-inject.png')

writeFileSync('scout-after-inject.json', JSON.stringify({ compInfo, injectResult, measure, errors }, null, 2), 'utf-8')
console.log('[12] JSON: scout-after-inject.json')

await browser.close()
console.log('\n=== 完成 ===')
