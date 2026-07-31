/**
 * yuque-editor-core 真实 DOM 侦察脚本
 * 目的：获取代码块/表格的真实层级结构和溢出数值
 * 运行：node scout-dom.mjs
 */
import { chromium } from 'playwright'

const BASE = 'http://127.0.0.1:5173/#/knowledge'

const result = {
  viewport: null,
  treeItems: [],
  editorLoaded: false,
  currentDocTitle: null,
  codeblocks: [],
  tables: [],
  domTree: null,
  consoleErrors: []
}

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  viewport: { width: 1600, height: 900 }
})
const page = await context.newPage()

// 收集控制台错误
page.on('console', msg => {
  if (msg.type() === 'error') {
    result.consoleErrors.push(msg.text())
  }
})
page.on('pageerror', err => {
  result.consoleErrors.push('PAGEERROR: ' + err.message)
})

console.log('[1] 导航到', BASE)
await page.goto(BASE, { waitUntil: 'domcontentloaded' })

// 清空 localStorage 让 mock 重新种子化
await page.evaluate(() => {
  try { localStorage.clear() } catch (e) {}
})
await page.reload({ waitUntil: 'domcontentloaded' })
await page.waitForTimeout(5000)

result.viewport = await page.evaluate(() => ({
  w: window.innerWidth,
  h: window.innerHeight
}))
console.log('[2] 视口尺寸:', result.viewport)

// 通过 Pinia store 直接打开含代码块和表格的文档（doc-tiptap）
const opened = await page.evaluate(async () => {
  try {
    const app = document.querySelector('#app').__vue_app__
    const pinia = app.config.globalProperties.$pinia
    const store = pinia._s.get('knowledge')
    if (!store) return { ok: false, reason: 'no store' }

    // 加载数据
    await store.loadCategories()
    await store.loadDocuments()

    // 找到 doc-tiptap 或含代码块的文档
    const target = store.documents.find(d => d.id === 'doc-tiptap') ||
                   store.documents.find(d => d.content && d.content.includes('<pre>'))
    if (!target) return {
      ok: false,
      reason: 'no target doc',
      docs: store.documents.map(d => ({ id: d.id, title: d.title, hasCode: !!d.content?.includes('<pre>') }))
    }

    await store.selectDocument(target)
    return { ok: true, docId: target.id, title: target.title }
  } catch (e) {
    return { ok: false, reason: e.message, stack: e.stack }
  }
})
console.log('[3] 直接打开文档结果:', opened)

await page.waitForTimeout(6000)  // 等编辑器渲染

// 获取编辑器真实 DOM 结构与溢出数值
const probeData = await page.evaluate(() => {
  const r = {
    editorExists: !!document.querySelector('.editor-wrapper'),
    neEngineExists: !!document.querySelector('.ne-engine'),
    neViewerExists: !!document.querySelector('.ne-viewer-body'),
    currentDocTitle: document.querySelector('.doc-title')?.value || null,
    codeblockCount: 0,
    tableCount: 0,
    codeblocks: [],
    tables: [],
    domTree: null,
    editorWrapperInfo: null,
    neEngineInfo: null
  }

  const wrapper = document.querySelector('.editor-wrapper')
  if (wrapper) {
    r.editorWrapperInfo = {
      scrollWidth: wrapper.scrollWidth,
      clientWidth: wrapper.clientWidth,
      offsetWidth: wrapper.offsetWidth,
      overflowX: getComputedStyle(wrapper).overflowX,
      isOverflow: wrapper.scrollWidth > wrapper.clientWidth + 1
    }
  }

  const engine = document.querySelector('.ne-engine, .ne-viewer-body')
  if (engine) {
    r.neEngineInfo = {
      tag: engine.tagName,
      class: engine.className,
      scrollWidth: engine.scrollWidth,
      clientWidth: engine.clientWidth,
      offsetWidth: engine.offsetWidth,
      overflowX: getComputedStyle(engine).overflowX,
      maxWidth: getComputedStyle(engine).maxWidth,
      isOverflow: engine.scrollWidth > engine.clientWidth + 1
    }
  }

  // 代码块
  const codeblocks = document.querySelectorAll('ne-codeblock, .ne-codeblock')
  r.codeblockCount = codeblocks.length
  codeblocks.forEach((cb, i) => {
    if (i >= 5) return
    const innerCode = cb.querySelector('.CodeMirror, .ne-codeblock-content')
    r.codeblocks.push({
      index: i,
      tag: cb.tagName,
      class: cb.className,
      scrollWidth: cb.scrollWidth,
      clientWidth: cb.clientWidth,
      offsetWidth: cb.offsetWidth,
      overflowX: getComputedStyle(cb).overflowX,
      maxWidth: getComputedStyle(cb).maxWidth,
      width: getComputedStyle(cb).width,
      isOverflow: cb.scrollWidth > cb.clientWidth + 1,
      innerTag: innerCode?.tagName,
      innerClass: innerCode?.className?.substring(0, 100),
      innerScrollWidth: innerCode?.scrollWidth,
      innerClientWidth: innerCode?.clientWidth,
      childrenInfo: Array.from(cb.children).map(c => ({
        tag: c.tagName,
        class: (c.className || '').toString().substring(0, 80),
        scrollW: c.scrollWidth,
        clientW: c.clientWidth
      }))
    })
  })

  // 表格
  const tables = document.querySelectorAll('ne-table, .ne-table, table.ne-table, table')
  r.tableCount = tables.length
  tables.forEach((t, i) => {
    if (i >= 5) return
    const parent = t.parentElement
    r.tables.push({
      index: i,
      tag: t.tagName,
      class: t.className,
      scrollWidth: t.scrollWidth,
      clientWidth: t.clientWidth,
      offsetWidth: t.offsetWidth,
      isOverflow: t.scrollWidth > t.clientWidth + 1,
      parentTag: parent?.tagName,
      parentClass: parent?.className?.substring(0, 80),
      parentOverflowX: parent ? getComputedStyle(parent).overflowX : null,
      parentScrollWidth: parent?.scrollWidth,
      parentClientWidth: parent?.clientWidth,
      cols: t.querySelectorAll('col, td, th').length
    })
  })

  // 容器树 - 加深到 12 层
  if (wrapper) {
    function dumpTree(el, depth) {
      if (!el || depth > 12) return null
      return {
        tag: el.tagName,
        class: (el.className || '').toString().substring(0, 80),
        sw: el.scrollWidth,
        cw: el.clientWidth,
        ox: getComputedStyle(el).overflowX,
        mw: getComputedStyle(el).maxWidth,
        ws: getComputedStyle(el).whiteSpace?.substring(0, 20),
        children: Array.from(el.children).slice(0, 6).map(c => dumpTree(c, depth + 1))
      }
    }
    r.domTree = dumpTree(wrapper, 0)
  }

  // 单独探查 ne-engine 内的所有 ne-* 自定义元素
  r.customElements = Array.from(document.querySelectorAll('[class*="ne-"], [class*="lake-"]'))
    .slice(0, 50)
    .map(el => ({
      tag: el.tagName,
      class: (el.className || '').toString().substring(0, 100),
      sw: el.scrollWidth,
      cw: el.clientWidth,
      isOverflow: el.scrollWidth > el.clientWidth + 1
    }))

  // 探查所有 pre / table / code 标签
  r.nativePreTags = document.querySelectorAll('pre').length
  r.nativeTableTags = document.querySelectorAll('table').length
  r.nativeCodeTags = document.querySelectorAll('code').length

  // 探查 ne-editor-wrap 内部完整结构
  const editorWrap = document.querySelector('.ne-editor-wrap')
  if (editorWrap) {
    r.editorWrapHTML = editorWrap.outerHTML.substring(0, 3000)
    r.editorWrapChildCount = editorWrap.children.length
  }

  return r
})

Object.assign(result, probeData)
console.log('\n[5] 编辑器加载状态:', probeData.editorExists, 'ne-engine:', probeData.neEngineExists)
console.log('[6] 当前文档:', probeData.currentDocTitle)
console.log('[7] 代码块数量:', probeData.codeblockCount, '表格数量:', probeData.tableCount)
console.log('[7.5] 原生标签: pre=', probeData.nativePreTags, 'table=', probeData.nativeTableTags, 'code=', probeData.nativeCodeTags)
console.log('[8] 编辑器容器信息:', JSON.stringify(probeData.editorWrapperInfo, null, 2))
console.log('[9] ne-engine 信息:', JSON.stringify(probeData.neEngineInfo, null, 2))
console.log('[10] 代码块详情:')
probeData.codeblocks.forEach(cb => console.log('   ', JSON.stringify(cb, null, 2)))
console.log('[11] 表格详情:')
probeData.tables.forEach(t => console.log('   ', JSON.stringify(t, null, 2)))
console.log('[12] DOM 树结构:')
console.log(JSON.stringify(probeData.domTree, null, 2))
console.log('\n[12.5] ne-editor-wrap 子节点数:', probeData.editorWrapChildCount)
console.log('[12.6] ne-editor-wrap outerHTML (前3000字符):')
console.log(probeData.editorWrapHTML)
console.log('\n[12.7] 自定义元素列表 (前50个):')
probeData.customElements.forEach((el, i) => console.log(`   #${i} <${el.tag}> class="${el.class}" sw=${el.sw} cw=${el.cw} overflow=${el.isOverflow}`))

// 截图
await page.screenshot({ path: 'scout-dom-screenshot.png', fullPage: false })
console.log('\n[13] 截图已保存: scout-dom-screenshot.png')

// 导出完整 JSON
import { writeFileSync } from 'fs'
writeFileSync('scout-dom-result.json', JSON.stringify(result, null, 2), 'utf-8')
console.log('[14] 完整结果已保存: scout-dom-result.json')

console.log('\n[15] 控制台错误:', result.consoleErrors.length, '条')
result.consoleErrors.forEach(e => console.log('   ', e))

await browser.close()
console.log('\n=== 侦察完成 ===')
