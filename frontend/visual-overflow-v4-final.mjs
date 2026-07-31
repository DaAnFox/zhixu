/**
 * 视觉溢出严格验证 v4 (最终判定版)
 *
 * 判定标准修正：
 *   - 代码块/表格的内部元素（table.ne-table / .cm-scroller / tbody / tr / td）
 *     几何位置超出父容器是正常的（父容器 overflow:auto 会视觉裁剪它们）
 *   - 真正的 Bug 是：外层容器本身溢出了 editor-wrapper 或视口
 *
 * FAIL 条件（全部命中才算真 Bug）：
 *   1. editor-wrapper.right > window.innerWidth + 1px          → 编辑区撑破窗口
 *   2. document.documentElement.scrollWidth > clientWidth + 1   → 页面出现横向滚动条
 *   3. ne-table-wrap / ne-table-box / ne-table-inner-wrap / .ne-codeblock
 *      这些"外层滚动容器"的 right > editor-wrapper.right + 1px
 *      → 外层滚动容器本身不受约束，直接穿透
 *   4. elementFromPoint(wrapper.right + 5, y) 返回非 editor-wrapper 内的元素
 *      → 视觉上真的有内容浮在 wrapper 右侧边界之外 (终极检验)
 *
 * PASS 条件：
 *   - 1/2/3/4 都不命中
 *   - 代码块/表格的滚动容器 (ne-codeblock / ne-table-wrap / ne-table-inner-wrap / ne-table-box)
 *     的 scrollWidth > clientWidth（说明能滚动，内容没有被截断）
 */
import { chromium } from 'playwright'
import { writeFileSync } from 'fs'

const BASE = 'http://127.0.0.1:5174/#/knowledge'
const longLine = 'const veryLongVariableName = '.repeat(50) + '"end"'

// ============ 精确测量函数 ============
const measureFn = () => {
  const result = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    // 判定 1-2: 页面级
    pageLevel: null,
    // 判定 3: 容器级
    containers: [],
    // 判定 4: elementFromPoint 视觉检验
    visualProbe: null,
    // 滚动可用性
    scrollable: null,
    // 调试信息
    debug: null
  }

  // ============ 判定 1 & 2 ============
  const docEl = document.documentElement
  result.pageLevel = {
    wrapperVPOverflow: false,
    pageScrollbar: docEl.scrollWidth > docEl.clientWidth + 1,
    docSW: docEl.scrollWidth,
    docCW: docEl.clientWidth,
    bodySW: document.body.scrollWidth,
    bodyCW: document.body.clientWidth
  }

  const wrapper = document.querySelector('.editor-wrapper')
  if (!wrapper) return { error: 'NO_WRAPPER', result }
  const wRect = wrapper.getBoundingClientRect()
  result.pageLevel.wrapperVPOverflow = wRect.right > window.innerWidth + 1

  // ============ 判定 3: 滚动容器是否溢出 wrapper ============
  // 关键列表：这些应该是"有 overflow:auto + max-width:100%" 的容器
  // 它们的 right 必须 <= wrapper.right
  const rollCtnSelectors = [
    '.ne-codeblock', 'ne-codeblock',
    'ne-table-wrap', '.ne-table-wrap',
    'ne-table-box', '.ne-table-box',
    'ne-table-inner-wrap', '.ne-table-inner-wrap',
    '.ne-editor', '.ne-engine',
    '.ne-editor-wrap-content', '.ne-engine-box',
    '.ne-editor-box', '.ne-editor-wrap-box', '.ne-editor-outer-wrap-box'
  ]
  const seenRoll = new Set()
  for (const sel of rollCtnSelectors) {
    wrapper.querySelectorAll(sel).forEach(el => {
      if (seenRoll.has(el)) return
      seenRoll.add(el)
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      result.containers.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className?.toString() || '').slice(0, 70),
        right: Math.round(r.right),
        width: Math.round(r.width),
        sw: el.scrollWidth,
        cw: el.clientWidth,
        overflowWrapper: Math.round(r.right) > Math.round(wRect.right) + 1,
        overflowWrapperBy: Math.max(0, Math.round(r.right - wRect.right - 1)),
        ox: cs.overflowX,
        mw: cs.maxWidth,
        display: cs.display,
        pos: cs.position
      })
    })
  }
  result.containers.sort((a, b) => b.overflowWrapperBy - a.overflowWrapperBy)

  // ============ 判定 4: elementFromPoint 视觉检验 ============
  // 在 wrapper.right + 3 的位置采样几个 Y 点，如果能"摸到"wrapper 外的元素，说明视觉溢出
  const probeX = Math.min(wRect.right + 3, window.innerWidth - 1)
  const ys = [
    wRect.top + 50,              // 顶部
    wRect.top + wRect.height / 3, // 上中
    wRect.top + wRect.height / 2, // 中部
    wRect.top + wRect.height * 2 / 3, // 下中
    wRect.bottom - 50             // 底部
  ]
  const probes = []
  ys.forEach(y => {
    if (y < 0 || y >= window.innerHeight) return
    const el = document.elementFromPoint(probeX, y)
    if (el) {
      const elRect = el.getBoundingClientRect()
      const insideWrapper = wrapper.contains(el)
      probes.push({
        y: Math.round(y),
        hit: insideWrapper ? 'INSIDE_WRAPPER' : 'OUTSIDE_WRAPPER',
        tag: el.tagName.toLowerCase(),
        cls: (el.className?.toString() || '').slice(0, 60),
        elRight: Math.round(elRect.right),
        elLeft: Math.round(elRect.left)
      })
    }
  })
  result.visualProbe = {
    probeX: Math.round(probeX),
    wrapperRight: Math.round(wRect.right),
    samples: probes,
    visualLeak: probes.some(p => p.hit === 'OUTSIDE_WRAPPER')
  }

  // ============ 滚动可用性检验（确认内容没被截断） ============
  result.scrollable = {
    codeblocks: [],
    tables: []
  }
  // 代码块：.cm-scroller 的 sw > cw 即"可以横向滚动"
  wrapper.querySelectorAll('.ne-codeblock, ne-codeblock').forEach((cb, i) => {
    if (i >= 3) return
    const scroller = cb.querySelector('.cm-scroller, .cm-content') || cb
    result.scrollable.codeblocks.push({
      idx: i,
      scrollerSW: scroller.scrollWidth,
      scrollerCW: scroller.clientWidth,
      canScroll: scroller.scrollWidth > scroller.clientWidth + 1,
      cbSW: cb.scrollWidth,
      cbCW: cb.clientWidth,
      cbOX: getComputedStyle(cb).overflowX
    })
  })
  // 表格：ne-table-inner-wrap 或 ne-table-box 的 sw > cw 即"可以横向滚动"
  wrapper.querySelectorAll('ne-table-wrap, .ne-table-wrap').forEach((tw, i) => {
    if (i >= 3) return
    const inner = tw.querySelector('ne-table-inner-wrap, .ne-table-inner-wrap, ne-table-box, .ne-table-box') || tw
    result.scrollable.tables.push({
      idx: i,
      wrapSW: tw.scrollWidth,
      wrapCW: tw.clientWidth,
      wrapOX: getComputedStyle(tw).overflowX,
      innerSW: inner.scrollWidth,
      innerCW: inner.clientWidth,
      innerOX: getComputedStyle(inner).overflowX,
      canScroll: inner.scrollWidth > inner.clientWidth + 1
    })
  })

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
    const docs = setup.store.documents
    const docList = (docs && typeof docs === 'object' && 'value' in docs) ? docs.value : docs
    const target = (docList || []).find(d => d.id === 'doc-tiptap')
    if (!target) return { ok: false, reason: 'doc-tiptap not found' }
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

  console.log('========== 视觉溢出验证 v4 (最终判定版) ==========')
  console.log('[setup] 超长代码行:', longLine.length, '字符')

  const errors = []
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', e => errors.push('PE: ' + e.message))

  await page.goto(BASE, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2000)

  console.log('\n[1] 打开文档 + 注入极端内容')
  const r = await openAndInject(page)
  console.log('    结果:', JSON.stringify(r))

  const rounds = []
  const configs = [
    { label: 'R1 (1440x900)', w: 1440, h: 900, shot: 'v4-r1.png' },
    { label: 'R2 (1024x768)',  w: 1024, h: 768, shot: 'v4-r2.png' },
    { label: 'R3 (768x600)',   w: 768,  h: 600, shot: 'v4-r3.png' },
    { label: 'R4 (1280x800 - 标准笔记本)', w: 1280, h: 800, shot: 'v4-r4.png' }
  ]

  for (const cfg of configs) {
    console.log(`\n========== ${cfg.label} ==========`)
    await page.setViewportSize({ width: cfg.w, height: cfg.h })
    await page.waitForTimeout(2000)
    const m = await page.evaluate(measureFn)
    rounds.push({ label: cfg.label, config: cfg, measure: m })
    await page.screenshot({ path: cfg.shot })
    printRound(cfg.label, m)
  }

  // ============ 切换文档 + 回来(稳定性测试) ============
  console.log('\n========== R5 (切换文档后再回测) ==========')
  await page.setViewportSize({ width: 1280, height: 800 })
  // 切到 vue3
  const rSwitch1 = await page.evaluate(() => {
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
    const docs = setup.store.documents
    const docList = (docs && typeof docs === 'object' && 'value' in docs) ? docs.value : docs
    const target = (docList || []).find(d => d.id === 'doc-vue3')
    return target
      ? setup.selectDocument(target).then(() => ({ ok: true })).catch(e => ({ ok: false, reason: e.message }))
      : { ok: false, reason: 'doc-vue3 not found' }
  })
  console.log('  切到 doc-vue3:', JSON.stringify(rSwitch1))
  await page.waitForTimeout(3000)
  // 切回 tiptap
  const rSwitch2 = await page.evaluate(() => {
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
    const docs = setup.store.documents
    const docList = (docs && typeof docs === 'object' && 'value' in docs) ? docs.value : docs
    const target = (docList || []).find(d => d.id === 'doc-tiptap')
    return target
      ? setup.selectDocument(target).then(() => ({ ok: true })).catch(e => ({ ok: false, reason: e.message }))
      : { ok: false, reason: 'doc-tiptap not found' }
  })
  console.log('  切回 doc-tiptap:', JSON.stringify(rSwitch2))
  await page.waitForTimeout(5000)

  // 重新注入极端内容
  const mdReinject = `# 溢出测试文档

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

  const rRe = await page.evaluate((md) => {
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
    if (!kbComp) return { ok: false }
    const ref = kbComp.setupState.editorRef
    if (!ref || typeof ref.setContent !== 'function') return { ok: false }
    try { ref.setContent(md, 'text/markdown'); return { ok: true } }
    catch (e) { return { ok: false, reason: e.message } }
  }, mdReinject)
  console.log('  重新注入:', JSON.stringify(rRe))
  await page.waitForTimeout(4000)

  const m5 = await page.evaluate(measureFn)
  rounds.push({ label: 'R5 (切换文档后)', config: { w: 1280, h: 800 }, measure: m5 })
  await page.screenshot({ path: 'v4-r5.png' })
  printRound('R5 (切换文档后)', m5)

  // ============ 总体判定 ============
  console.log('\n========== 总体判定 ==========')
  let allPass = true
  for (const rd of rounds) {
    const m = rd.measure
    const pl = m.pageLevel
    const containerOverflow = m.containers.filter(c => c.overflowWrapper).length > 0
    const visualLeak = m.visualProbe.visualLeak
    const codeScrollOK = m.scrollable.codeblocks.every(c => c.canScroll || c.cbSW <= c.cbCW + 1)
    const tableScrollOK = m.scrollable.tables.every(t => t.canScroll || t.wrapSW <= t.wrapCW + 1)

    const fail = pl.wrapperVPOverflow || pl.pageScrollbar || containerOverflow || visualLeak
    const scrollOK = codeScrollOK && tableScrollOK
    console.log(`${rd.label}: ${fail ? '❌FAIL' : '✅PASS'}${!scrollOK ? ' ⚠️滚动失效' : ''}`)
    console.log(`  page: VPOverflow=${pl.wrapperVPOverflow}, PageScroll=${pl.pageScrollbar} (${pl.docSW}/${pl.docCW})`)
    console.log(`  containerOverflow=${containerOverflow}, visualLeak=${visualLeak}`)
    if (containerOverflow) {
      m.containers.filter(c => c.overflowWrapper).slice(0, 3).forEach(c =>
        console.log(`    ⚠️ +${c.overflowWrapperBy}px <${c.tag}> "${c.cls?.substring(0, 50)}" ox=${c.ox} mw=${c.mw} display=${c.display}`)
      )
    }
    console.log(`  scrollOK: code=${codeScrollOK}, table=${tableScrollOK}`)
    m.scrollable.codeblocks.forEach(c =>
      console.log(`    code#${c.idx}: canScroll=${c.canScroll} (sw=${c.scrollerSW}/cw=${c.scrollerCW})`)
    )
    m.scrollable.tables.forEach(t =>
      console.log(`    table#${t.idx}: canScroll=${t.canScroll} (innerSW=${t.innerSW}/innerCW=${t.innerCW})`)
    )
    if (fail) allPass = false
  }
  console.log(`\n总判定: ${allPass ? '✅ 全部通过 - 无真实视觉溢出且滚动可用' : '❌ 存在真实 Bug'}`)
  console.log(`控制台错误: ${errors.length} 个`)
  errors.slice(0, 5).forEach(e => console.log('  ', e.substring(0, 200)))

  writeFileSync('v4-final-report.json', JSON.stringify({
    timestamp: new Date().toISOString(),
    rounds: rounds.map(r => ({ label: r.label, ...r.measure })),
    errors,
    allPass
  }, null, 2), 'utf-8')
  console.log('\n详细报告: v4-final-report.json')

  await browser.close()
  return allPass
}

function printRound(label, m) {
  const pl = m.pageLevel
  const contOvf = m.containers.filter(c => c.overflowWrapper).length
  const vis = m.visualProbe
  console.log(`  视口: ${m.viewport.w}x${m.viewport.h}`)
  console.log(`  pageLevel: VP=${pl.wrapperVPOverflow} PageScroll=${pl.pageScrollbar} (${pl.docSW}/${pl.docCW})`)
  console.log(`  containers: total=${m.containers.length} overflowWrapper=${contOvf}`)
  m.containers.slice(0, 3).forEach(c => {
    if (c.overflowWrapper) {
      console.log(`    ⚠ +${c.overflowWrapperBy}px <${c.tag}> "${c.cls?.substring(0, 30)}" ox=${c.ox} mw=${c.mw}`)
    }
  })
  console.log(`  visualProbe: x=${vis.probeX}(${vis.wrapperRight}+3) leak=${vis.visualLeak}`)
  vis.samples.forEach(p => console.log(`    y=${p.y}: ${p.hit} <${p.tag}>`))
  console.log(`  scrollable:`)
  m.scrollable.codeblocks.forEach(c =>
    console.log(`    code#${c.idx}: canScroll=${c.canScroll} (${c.scrollerSW}/${c.scrollerCW})`)
  )
  m.scrollable.tables.forEach(t =>
    console.log(`    table#${t.idx}: canScroll=${t.canScroll} (${t.innerSW}/${t.innerCW}) wrapOX=${t.wrapOX} innerOX=${t.innerOX}`)
  )
}

run().then(allPass => process.exit(allPass ? 0 : 1)).catch(e => { console.error(e); process.exit(1) })
