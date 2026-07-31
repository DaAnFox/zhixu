/**
 * 视觉溢出严格验证 v3
 *
 * 核心改进：不再只看外层容器，而是遍历所有 DOM 元素，
 * 真实检测"视觉上"超出 editor-wrapper 右边界的元素。
 *
 * 判定标准（硬规则，任一命中即 FAIL）：
 *   1. document.documentElement.scrollWidth > clientWidth  → 页面有横向滚动条
 *   2. 存在任何元素 right > editor-wrapper.right + 1px     → 元素几何溢出
 *   3. editor-wrapper.right > window.innerWidth + 1px       → 编辑区超出视口
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5174/#/knowledge'
const longLine = 'const veryLongVariableName = '.repeat(50) + '"end"'

// ============ 视觉溢出测量函数（严格版）============
const visualMeasureFn = () => {
  const result = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    // 规则 1: 页面级横向滚动条
    pageHorizontalScroll: {
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
      bodySW: document.body.scrollWidth,
      bodyCW: document.body.clientWidth,
      hasScrollbar: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
    },
    // 规则 2: editor-wrapper 边界
    wrapper: null,
    // 规则 3: 编辑区内所有超出 wrapper.right 的元素
    overflowers: [],
    // 代码块详细
    codeblocks: [],
    // 表格详细
    tables: [],
    // 容器链每层 rectRight
    chain: []
  }

  const wrapper = document.querySelector('.editor-wrapper')
  if (!wrapper) return { error: 'NO_WRAPPER', result }

  const wRect = wrapper.getBoundingClientRect()
  result.wrapper = {
    left: Math.round(wRect.left),
    right: Math.round(wRect.right),
    width: Math.round(wRect.width),
    sw: wrapper.scrollWidth,
    cw: wrapper.clientWidth,
    ox: getComputedStyle(wrapper).overflowX,
    isOverflow_sw: wrapper.scrollWidth > wrapper.clientWidth + 1,
    isOverflow_viewport: wRect.right > window.innerWidth + 1
  }

  // 找所有元素，筛选真正视觉溢出的（display:none / 0尺寸的跳过）
  const all = wrapper.querySelectorAll('*')
  const overflowers = []
  all.forEach(el => {
    const r = el.getBoundingClientRect()
    if (r.width < 5 || r.height < 5) return // 跳过尺寸太小的元素
    if (Math.round(r.right) <= wRect.right + 1) return
    overflowers.push({
      tag: el.tagName.toLowerCase(),
      cls: (el.className?.toString() || '').slice(0, 80),
      right: Math.round(r.right),
      overflow: Math.round(r.right - wRect.right),
      width: Math.round(r.width),
      ox: getComputedStyle(el).overflowX
    })
  })
  overflowers.sort((a, b) => b.overflow - a.overflow)
  result.overflowers = overflowers.slice(0, 20)

  // 代码块详细测量（含内部 scroller）
  const cbs = wrapper.querySelectorAll('ne-codeblock, .ne-codeblock')
  cbs.forEach((cb, i) => {
    if (i >= 5) return
    const r = cb.getBoundingClientRect()
    const scroller = cb.querySelector('.cm-scroller, .cm-content')
    const sr = scroller?.getBoundingClientRect()
    result.codeblocks.push({
      idx: i,
      tag: cb.tagName.toLowerCase(),
      cls: (cb.className?.toString() || '').slice(0, 80),
      width: Math.round(r.width),
      sw: cb.scrollWidth,
      cw: cb.clientWidth,
      right: Math.round(r.right),
      overflow: Math.max(0, Math.round(r.right - wRect.right)),
      ox: getComputedStyle(cb).overflowX,
      hasScroller: !!scroller,
      scrollerRight: sr ? Math.round(sr.right) : null,
      scrollerOverflow: sr ? Math.max(0, Math.round(sr.right - wRect.right)) : null,
      scrollerSW: scroller?.scrollWidth,
      scrollerCW: scroller?.clientWidth
    })
  })

  // 表格详细测量（含内部 table）
  const tableElems = wrapper.querySelectorAll('ne-table-wrap, ne-table-box, .ne-table-wrap, .ne-table-box, table.ne-table, table')
  const seen = new Set()
  tableElems.forEach((t, i) => {
    if (seen.has(t)) return
    seen.add(t)
    if (i >= 10) return
    const r = t.getBoundingClientRect()
    const innerTable = t.tagName !== 'TABLE' ? t.querySelector('table') : null
    const ir = innerTable?.getBoundingClientRect()
    result.tables.push({
      idx: i,
      tag: t.tagName.toLowerCase(),
      cls: (t.className?.toString() || '').slice(0, 80),
      width: Math.round(r.width),
      sw: t.scrollWidth,
      cw: t.clientWidth,
      right: Math.round(r.right),
      overflow: Math.max(0, Math.round(r.right - wRect.right)),
      ox: getComputedStyle(t).overflowX,
      display: getComputedStyle(t).display,
      innerTable: innerTable ? {
        width: Math.round(ir.width),
        sw: innerTable.scrollWidth,
        cw: innerTable.clientWidth,
        right: Math.round(ir.right),
        overflow: Math.max(0, Math.round(ir.right - wRect.right))
      } : null
    })
  })

  // 容器链（从 wrapper 一直到 .ne-engine）
  let cur = wrapper
  const stopClasses = ['ne-engine', 'ne-codeblock', 'ne-table-wrap', 'ne-table-box']
  let depth = 0
  while (cur && depth < 20) {
    const r = cur.getBoundingClientRect()
    const cs = getComputedStyle(cur)
    result.chain.push({
      depth,
      tag: cur.tagName.toLowerCase(),
      cls: (cur.className?.toString() || '').slice(0, 60),
      right: Math.round(r.right),
      overflow: Math.max(0, Math.round(r.right - wRect.right)),
      sw: cur.scrollWidth,
      cw: cur.clientWidth,
      ox: cs.overflowX,
      mw: cs.maxWidth,
      minw: cs.minWidth,
      width: cs.width
    })
    // 找下一个有意义的子元素（往内容区走）
    const next =
      cur.querySelector('.ne-editor-wrap-content') ||
      cur.querySelector('.ne-engine-box') ||
      cur.querySelector('.ne-engine') ||
      cur.querySelector('ne-hole') ||
      null
    if (!next) break
    cur = next
    depth++
  }

  return result
}

// ============ 打开 + 注入 ============
const openAndInject = async (page) => {
  await page.evaluate(() => localStorage.removeItem('zhixu-mock-data'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(3000)

  // 打开 doc-tiptap
  const r1 = await page.evaluate(() => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false, reason: 'no KB' }
    const setup = kbComp.setupState
    // Pinia ref: 可能是 .documents (直接数组) 或 .documents.value
    const docs = setup.store.documents
    const docList = (docs && typeof docs === 'object' && 'value' in docs) ? docs.value : docs
    const target = (docList || []).find(d => d.id === 'doc-tiptap')
    if (!target) return { ok: false, reason: 'doc-tiptap not found, list len=' + (docList?.length || 0) }
    return setup.selectDocument(target)
      .then(() => ({ ok: true }))
      .catch(e => ({ ok: false, reason: e.message }))
  })
  await page.waitForTimeout(6000)
  if (!r1.ok) return r1

  // 注入 markdown 极端内容
  const md = `# 溢出测试文档

## 1. 超长单行代码（应触发横向滚动）

\`\`\`javascript
${longLine}
\`\`\`

## 2. 超多列宽表格（应触发横向滚动）

| 列1_长表头 | 列2_长表头 | 列3_长表头 | 列4_长表头 | 列5_长表头 | 列6_长表头 | 列7_长表头 | 列8_长表头 | 列9_长表头 | 列10_长表头 | 列11_长表头 | 列12_长表头 | 列13_长表头 | 列14_长表头 | 列15_长表头 | 列16_长表头 | 列17_长表头 | 列18_长表头 | 列19_长表头 | 列20_长表头 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 单元格内容_1_很长很长很长很长 | 单元格内容_2_很长很长很长很长 | 单元格内容_3_很长很长很长很长 | 单元格内容_4_很长很长很长很长 | 单元格内容_5_很长很长很长很长 | 单元格内容_6_很长很长很长很长 | 单元格内容_7_很长很长很长很长 | 单元格内容_8_很长很长很长很长 | 单元格内容_9_很长很长很长很长 | 单元格内容_10_很长很长很长很长 | 单元格内容_11_很长很长很长很长 | 单元格内容_12_很长很长很长很长 | 单元格内容_13_很长很长很长很长 | 单元格内容_14_很长很长很长很长 | 单元格内容_15_很长很长很长很长 | 单元格内容_16_很长很长很长很长 | 单元格内容_17_很长很长很长很长 | 单元格内容_18_很长很长很长很长 | 单元格内容_19_很长很长很长很长 | 单元格内容_20_很长很长很长很长 |

## 3. 普通段落

这是一段普通文字，用于验证非溢出场景渲染正常。`

  const r2 = await page.evaluate((md) => {
    const allEls = document.querySelectorAll('*')
    let kbComp = null
    for (const el of allEls) {
      const comp = el.__vueParentComponent
      if (comp) {
        let cur = comp
        while (cur) {
          if (cur.type?.__name === 'KnowledgeBase') { kbComp = cur; break }
          cur = cur.parent
        }
        if (kbComp) break
      }
    }
    if (!kbComp) return { ok: false, reason: 'no KB' }
    const ref = kbComp.setupState.editorRef
    if (!ref || typeof ref.setContent !== 'function') return { ok: false, reason: 'no editorRef' }
    try { ref.setContent(md, 'text/markdown'); return { ok: true } }
    catch (e) { return { ok: false, reason: e.message } }
  }, md)
  await page.waitForTimeout(5000)
  return r2
}

// ============ 主流程 ============
async function run() {
  const browser = await chromium.launch({ headless: true })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()

  console.log('========== 视觉溢出严格验证 v3 ==========')
  console.log('[setup] 超长代码行:', longLine.length, '字符')

  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push('PE: ' + e.message))

  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)

  console.log('\n[1] 打开文档 + 注入极端内容')
  const r = await openAndInject(page)
  console.log('    结果:', JSON.stringify(r))

  console.log('\n========== R1: 1440x900 基础测试 ==========')
  const m1 = await page.evaluate(visualMeasureFn)
  printMeasure(m1, 'R1')
  await page.screenshot({ path: 'v3-r1.png' })

  console.log('\n========== R2: 1024x768 中等窗口 ==========')
  await page.setViewportSize({ width: 1024, height: 768 })
  await page.waitForTimeout(2000)
  const m2 = await page.evaluate(visualMeasureFn)
  printMeasure(m2, 'R2')
  await page.screenshot({ path: 'v3-r2.png' })

  console.log('\n========== R3: 768x600 小窗口（临界）==========')
  await page.setViewportSize({ width: 768, height: 600 })
  await page.waitForTimeout(2000)
  const m3 = await page.evaluate(visualMeasureFn)
  printMeasure(m3, 'R3')
  await page.screenshot({ path: 'v3-r3.png' })

  // ========== 总体判定 ==========
  console.log('\n========== 总体判定 ==========')
  const rounds = [
    { label: 'R1 (1440)', m: m1 },
    { label: 'R2 (1024)', m: m2 },
    { label: 'R3 (768)',  m: m3 }
  ]
  let allPass = true
  for (const { label, m } of rounds) {
    const pageScroll = m.pageHorizontalScroll.hasScrollbar
    const overflowers = m.overflowers.length
    const wrapperVP = m.wrapper?.isOverflow_viewport
    const fail = pageScroll || overflowers > 0 || wrapperVP
    console.log(`${label}: ${fail ? '❌FAIL' : '✅PASS'} (pageScroll=${pageScroll}, overflowers=${overflowers}, wrapperVP=${wrapperVP})`)
    if (fail) {
      allPass = false
      console.log(`  前5溢出元素:`)
      m.overflowers.slice(0, 5).forEach(o => console.log(`    +${o.overflow}px <${o.tag}> "${o.cls?.substring(0, 50)}" right=${o.right}`))
    }
  }
  console.log(`\n总判定: ${allPass ? '✅ 全部通过' : '❌ 存在视觉溢出，需要修复'}`)

  writeFileSync('v3-report.json', JSON.stringify({
    timestamp: new Date().toISOString(),
    R1_1440: m1, R2_1024: m2, R3_768: m3, errors, allPass
  }, null, 2), 'utf-8')
  console.log('\n详细报告: v3-report.json')

  await browser.close()
}

function printMeasure(m, label) {
  console.log(`\n  ${label} 视口: ${m.viewport.w}x${m.viewport.h}`)
  console.log(`  页面横向滚动条: ${m.pageHorizontalScroll.hasScrollbar} (sw=${m.pageHorizontalScroll.sw} cw=${m.pageHorizontalScroll.cw})`)
  console.log(`  editor-wrapper: right=${m.wrapper?.right}, sw=${m.wrapper?.sw}, cw=${m.wrapper?.cw}, ox=${m.wrapper?.ox}, isOverflow_viewport=${m.wrapper?.isOverflow_viewport}`)
  console.log(`  溢出元素数: ${m.overflowers.length}`)
  m.overflowers.slice(0, 5).forEach(o => console.log(`    +${o.overflow}px <${o.tag}> "${o.cls?.substring(0, 40)}"`))
  console.log(`  代码块:`)
  m.codeblocks.forEach(c => console.log(`    #${c.idx} <${c.tag}> sw=${c.sw} cw=${c.cw} right=${c.right} overflow=${c.overflow} ox=${c.ox} [scroller:+${c.scrollerOverflow ?? 'n/a'}px]`))
  console.log(`  表格:`)
  m.tables.forEach(t => console.log(`    #${t.idx} <${t.tag}> sw=${t.sw} cw=${t.cw} right=${t.right} overflow=${t.overflow} ox=${t.ox} display=${t.display} [inner:+${t.innerTable?.overflow ?? 'n/a'}px]`))
  console.log(`  容器链 right 传递:`)
  m.chain.forEach(c => console.log(`    d${c.depth} <${c.tag}> right=${c.right} (+${c.overflow}ox=${c.ox} mw=${c.mw} minw=${c.minw}`))
}

run().catch(e => { console.error(e); process.exit(1) })
